mod auth;
mod challenges;
mod confirming;
mod errors;
mod games;
mod ladder;
mod limits;
mod lobby;
mod mail;
mod names;
mod origin;
mod players;
mod random;
mod ratings;
mod resetting;
mod reviews;
mod rooms;
mod sockets;
mod watch;
mod wire;

use std::net::SocketAddr;

use axum::Router;
use axum::extract::{FromRef, Request};
use axum::http::{HeaderValue, header};
use axum::middleware::{Next, from_fn, map_request};
use axum::response::Response;
use axum::routing::{get, get_service};
use axum::serve::ListenerExt;
use sqlx::PgPool;
use tower_http::services::{ServeDir, ServeFile};
use tracing_subscriber::EnvFilter;

/// The client's build: SvelteKit's prerendered pages and their assets.
const CLIENT: &str = "client/build";
/// The page that boots the client for a path no page was prerendered for, such as a game's,
/// whose id is only known once someone plays it. See client/vite.config.ts.
const CLIENT_FALLBACK: &str = "client/build/200.html";

/// What every request handler can reach.
#[derive(Clone)]
pub struct App {
    pub db: PgPool,
    pub rooms: rooms::Rooms,
    pub reviews: reviews::room::ReviewRooms,
    pub finished_boards: watch::FinishedBoards,
    pub lobby: lobby::Lobby,
    pub mail: mail::Mail,
    pub limits: limits::Limits,
}

impl FromRef<App> for PgPool {
    fn from_ref(app: &App) -> Self {
        app.db.clone()
    }
}

#[tokio::main]
async fn main() {
    // What the server says about itself, at the level RUST_LOG asks for: info unless told.
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    // `vo-server mail <address>` sends one email and stops: to see that the key and the domain
    // work. On the server, with its settings: see deploy/README.md.
    if std::env::args().nth(1).as_deref() == Some("mail") {
        let to = std::env::args()
            .nth(2)
            .expect("usage: vo-server mail <address>");
        let key = random::hex(16).expect("randomness for the email's key");
        let email = mail::Email {
            key: &key,
            to: &to,
            subject: "Vo can send email",
            text: "This is a test from the server at playvo.org. Nothing to do.",
            html: "<p>This is a test from the server at playvo.org. Nothing to do.</p>",
        };
        match mail::Mail::from_env().send(&email).await {
            Ok(()) => return,
            Err(error) => panic!("couldn't send it: {error}"),
        }
    }

    let url = std::env::var("DATABASE_URL").expect("DATABASE_URL is not set");
    let db = PgPool::connect(&url).await.unwrap();
    sqlx::migrate!().run(&db).await.unwrap();
    // `vo-server rerate` rates every rated game again and stops, without touching games being
    // played: for the end-to-end tests, which make rated games straight in the database.
    if std::env::args().nth(1).as_deref() == Some("rerate") {
        let rated = ratings::store::rerate(&db).await.unwrap();
        tracing::info!(rated, "rated every game again");
        return;
    }
    let interrupted = games::interrupt_unfinished(&db).await.unwrap();
    if interrupted > 0 {
        tracing::info!(interrupted, "ended unfinished games as interrupted");
    }
    // After a change to the rating model, or to the ladder's sizes, every rated game is rated again before anyone can
    // play: a rated game can't be made or end while a player's belief is in the old model. Every
    // game has ended by now and none can start, so none ends partway through.
    if ratings::store::outdated(&db).await.unwrap() {
        let rated = ratings::store::rerate(&db).await.unwrap();
        tracing::info!(
            rated,
            "the rating model or the ladder changed: rated every game again"
        );
    }
    let app = App {
        db,
        rooms: rooms::Rooms::default(),
        reviews: reviews::room::ReviewRooms::default(),
        finished_boards: watch::FinishedBoards::default(),
        lobby: lobby::Lobby::default(),
        mail: mail::Mail::from_env(),
        limits: limits::Limits::default(),
    };

    // The client's build: its pages and their files, and for a path no page was prerendered for,
    // the page that boots the client. Each file goes compressed to a browser that takes it, from
    // the copies the build wrote beside it (client/scripts/compress.mjs).
    let pages = Router::new()
        .route("/c/{id}", get_service(boot_page()))
        .route("/game/{id}", get_service(boot_page()))
        .route("/player/{name}", get_service(boot_page()))
        .route("/review/{key}", get_service(boot_page()))
        .fallback_service(
            ServeDir::new(CLIENT)
                .precompressed_br()
                .precompressed_gzip(),
        )
        .layer(map_request(add_html))
        .layer(from_fn(cache_control));

    let routes = Router::new()
        .nest(
            "/api",
            auth::routes()
                .merge(confirming::routes())
                .merge(resetting::routes())
                .merge(challenges::routes())
                .merge(games::routes())
                .merge(players::routes())
                .merge(watch::routes())
                .merge(ladder::routes())
                .merge(reviews::routes()),
        )
        .route("/ws/lobby", get(lobby::play_socket))
        .route("/ws/link/{id}", get(lobby::link_socket))
        .route("/ws/game/{id}", get(rooms::socket))
        .route("/ws/review/{key}", get(reviews::room::socket))
        .with_state(app)
        .layer(from_fn(origin::only_this_site))
        .fallback_service(pages);

    // Loopback unless VO_ADDR says otherwise, e.g. VO_ADDR=0.0.0.0:3000 to try it from a phone.
    let addr = std::env::var("VO_ADDR").unwrap_or_else(|_| "127.0.0.1:3000".into());
    // Each message goes the moment it's written. Otherwise a small one waits, as TCP's default
    // has it, for the tab to acknowledge the last, which a tab that only listens, as the player
    // not to move does, only gets round to after tens of milliseconds, or 200 on Windows.
    let listener = tokio::net::TcpListener::bind(&addr)
        .await
        .unwrap()
        .tap_io(|tcp| {
            if let Err(error) = tcp.set_nodelay(true) {
                tracing::warn!(%error, "couldn't send each message at once");
            }
        });
    tracing::info!("Vo is on http://{addr}");
    // Who connected goes with each request, for `limits`.
    let service = routes.into_make_service_with_connect_info::<SocketAddr>();
    axum::serve(listener, service).await.unwrap();
}

/// The page that boots the client, for a path that has no page of its own to prerender: a
/// challenge's, a game's, a player's or a review's, which only exist once someone makes them.
fn boot_page() -> ServeFile {
    ServeFile::new(CLIENT_FALLBACK)
        .precompressed_br()
        .precompressed_gzip()
}

/// How long a browser may keep what the client's build sends. A file whose name changes whenever
/// what's in it does, as SvelteKit's under /_app/immutable/ and the bot's under /bot/<release>/
/// do, is kept for a year without asking; anything else, a page above all, is asked about again
/// each time, so a new build shows at once, as is a file that isn't there.
async fn cache_control(request: Request, next: Next) -> Response {
    let path = request.uri().path();
    let named_for_contents = path.starts_with("/_app/immutable/") || path.starts_with("/bot/");
    let mut response = next.run(request).await;
    let kept = named_for_contents && response.status().is_success();
    let value = if kept {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static(value));
    response
}

/// SvelteKit writes the page at /learn as learn.html, so a path whose last part has no
/// extension gets ".html" before ServeDir looks for it. This also keeps a learn/ folder
/// of child pages from shadowing learn.html. "/" is left alone and serves index.html.
async fn add_html(mut request: Request) -> Request {
    let path = request.uri().path();
    let last = path.rsplit('/').next().unwrap_or_default();
    if !last.is_empty()
        && !last.contains('.')
        && let Ok(uri) = format!("{path}.html").parse()
    {
        *request.uri_mut() = uri;
    }
    request
}
