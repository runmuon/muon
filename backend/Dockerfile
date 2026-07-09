# ---- build ----
FROM rust:1-slim-bookworm AS build
WORKDIR /app
RUN apt-get update && apt-get install -y pkg-config && rm -rf /var/lib/apt/lists/*
# cache deps
COPY Cargo.toml Cargo.lock* ./
RUN mkdir src && echo 'fn main(){}' > src/main.rs && echo '' > src/lib.rs \
    && cargo build --release 2>/dev/null || true
# real sources
COPY . .
RUN touch src/main.rs src/lib.rs && cargo build --release

# ---- runtime ----
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/target/release/muon /usr/local/bin/muon
COPY --from=build /app/migrations ./migrations
ENV MUON_BIND=0.0.0.0:8080
EXPOSE 8080
ENTRYPOINT ["muon"]
CMD ["serve"]
