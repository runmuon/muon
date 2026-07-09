use clap::{Parser, Subcommand};
use muon::{app, config::Config, db, AppState};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt, EnvFilter};

#[derive(Parser)]
#[command(name = "muon", version, about = "Muon analytics — fast, Umami-compatible")]
struct Cli {
    #[command(subcommand)]
    command: Option<Command>,
}

#[derive(Subcommand)]
enum Command {
    /// Run the HTTP server (default).
    Serve,
    /// Apply database migrations and exit.
    Migrate,
    /// Insert a demo account + project + sample traffic.
    Seed,
    /// Best-effort import from an existing Umami PostgreSQL database.
    ImportUmami {
        #[arg(long)]
        database_url: String,
    },
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::registry()
        .with(EnvFilter::try_from_default_env().unwrap_or_else(|_| "info,muon=debug".into()))
        .with(tracing_subscriber::fmt::layer())
        .init();

    let cli = Cli::parse();
    let config = Config::from_env()?;
    let pool = db::connect(&config.database_url).await?;

    match cli.command.unwrap_or(Command::Serve) {
        Command::Migrate => {
            db::migrate(&pool).await?;
            tracing::info!("migrations applied");
        }
        Command::Seed => {
            db::migrate(&pool).await?;
            muon::seed::run(&pool, &config).await?;
            tracing::info!("seed complete");
        }
        Command::ImportUmami { database_url } => {
            db::migrate(&pool).await?;
            let report = muon::import::import_umami(&pool, &database_url).await?;
            tracing::info!(?report, "umami import complete");
        }
        Command::Serve => {
            db::migrate(&pool).await?;
            let bind = config.bind.clone();
            let state = AppState::new(pool, config);
            let router = app(state);
            let listener = tokio::net::TcpListener::bind(&bind).await?;
            tracing::info!("muon listening on {bind}");
            axum::serve(
                listener,
                router.into_make_service_with_connect_info::<std::net::SocketAddr>(),
            )
            .await?;
        }
    }
    Ok(())
}
