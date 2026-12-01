mod auth;
mod challenges;
mod errors;
mod games;
mod lobby;
mod names;
mod players;
mod random;
mod rooms;
mod sockets;
mod watch;
mod wire;

use axum::Router;
use axum::extract::{FromRef, Request};
use axum::middleware::map_request;
use axum::routing::{get, get_service};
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
    pub lobby: lobby::Lobby,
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

    let url = std::env::var("DATABASE_URL").expect("DATABASE_URL is not set");
    let db = PgPool::connect(&url).await.unwrap();
    sqlx::migrate!().run(&db).await.unwrap();
    let interrupted = games::interrupt_unfinished(&db).await.unwrap();
    if interrupted > 0 {
        tracing::info!(interrupted, "ended unfinished games as interrupted");
    }
    let app = App {
        db,
        rooms: rooms::Rooms::default(),
        lobby: lobby::Lobby::default(),
    };

    let pages = Router::new()
        .fallback_service(ServeDir::new(CLIENT))
        .layer(map_request(add_html));

    let routes = Router::new()
        .nest(
            "/api",
            auth::routes()
                .merge(challenges::routes())
                .merge(games::routes())
                .merge(players::routes())
                .merge(watch::routes()),
        )
        .route("/ws/lobby", get(lobby::play_socket))
        .route("/ws/link/{id}", get(lobby::link_socket))
        .route("/ws/game/{id}", get(rooms::socket))
        .route("/c/{id}", get_service(ServeFile::new(CLIENT_FALLBACK)))
        .route("/game/{id}", get_service(ServeFile::new(CLIENT_FALLBACK)))
        .route(
            "/player/{name}",
            get_service(ServeFile::new(CLIENT_FALLBACK)),
        )
        .with_state(app)
        .fallback_service(pages);

    // Loopback unless VO_ADDR says otherwise, e.g. VO_ADDR=0.0.0.0:3000 to try it from a phone.
    let addr = std::env::var("VO_ADDR").unwrap_or_else(|_| "127.0.0.1:3000".into());
    let listener = tokio::net::TcpListener::bind(&addr).await.unwrap();
    tracing::info!("Vo is on http://{addr}");
    axum::serve(listener, routes).await.unwrap();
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
