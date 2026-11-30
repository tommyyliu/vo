mod auth;

use axum::Router;
use axum::extract::Request;
use axum::middleware::map_request;
use sqlx::PgPool;
use tower_http::services::ServeDir;

#[tokio::main]
async fn main() {
    let url = std::env::var("DATABASE_URL").expect("DATABASE_URL is not set");
    let db = PgPool::connect(&url).await.unwrap();
    sqlx::migrate!().run(&db).await.unwrap();

    let pages = Router::new()
        .fallback_service(ServeDir::new("client/build"))
        .layer(map_request(add_html));

    let app = Router::new()
        .nest("/api", auth::routes())
        .with_state(db)
        .fallback_service(pages);

    // Loopback unless VO_ADDR says otherwise, e.g. VO_ADDR=0.0.0.0:3000 to try it from a phone.
    let addr = std::env::var("VO_ADDR").unwrap_or_else(|_| "127.0.0.1:3000".into());
    let listener = tokio::net::TcpListener::bind(&addr).await.unwrap();
    println!("Vo is on http://{addr}");
    axum::serve(listener, app).await.unwrap();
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
