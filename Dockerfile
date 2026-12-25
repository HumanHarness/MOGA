# MOGA's MCP server in a container: `docker build -t moga . && docker run -i --rm moga`.
# The image runs what npm installs (scripts/npm-package.ts, scripts/engine-package.ts), built here from this checkout for
# the image's own architecture: the CLI and MCP server, and MOGA's engine, which draws every still and video. There is
# no GPU in it, so the engine draws on the processor with Mesa's Vulkan driver; ffmpeg encodes MP4s. Chromium for
# <Html> layers is downloaded into the MOGA home the first time one is drawn (ops/cef.ts).
FROM node:26-trixie AS build
RUN apt-get update && apt-get install -y --no-install-recommends rustup clang cmake ninja-build pkg-config libfontconfig1-dev
RUN npm install -g pnpm
WORKDIR /src
COPY . .
# the TSX format's Wasm, which Git does not carry, then the engine: with CEF (downloaded to be linked against) and without.
# cargo installs the Rust that rust-toolchain.toml pins
RUN cargo install wasm-bindgen-cli --locked --version "$(grep -A1 '^name = "wasm-bindgen"$' engine/Cargo.lock | sed -n 's/^version = "\(.*\)"$/\1/p')" \
  && PATH="$HOME/.cargo/bin:$PATH" node scripts/format-wasm.ts
RUN mkdir /engine \
  && CEF_PATH=/tmp/cef cargo build --release --features cef --bin moga-gpu --manifest-path engine/Cargo.toml \
  && cp engine/target/release/moga-gpu /engine/moga-gpu-cef \
  && cargo build --release --bin moga-gpu -p moga-gpu -p moga-denoise --bin moga-denoise --manifest-path engine/Cargo.toml \
  && cp engine/target/release/moga-gpu engine/target/release/moga-denoise /engine/ \
  && rm -rf engine/target /tmp/cef
RUN pnpm install --frozen-lockfile --ignore-scripts
# installed as npm installs it, but for the Agent SDK's own copy of Claude Code (400 MB): nothing in here starts it
RUN node scripts/engine-package.ts --bin /engine --out /packages \
  && node scripts/npm-package.ts --no-studio \
  && mkdir /app && cd /app && echo '{"private":true}' > package.json \
  && npm install --no-audit --no-fund --install-links /src/out/npm /packages/*.tgz \
  && rm -rf node_modules/@anthropic-ai/claude-agent-sdk-*

FROM node:26-trixie-slim
# ffmpeg, the driver and font library the engine draws with, and the libraries Chromium asks of the system
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates bzip2 ffmpeg mesa-vulkan-drivers libfontconfig1 \
  libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 libatspi2.0-0t64 libcairo2 libcups2t64 libdbus-1-3 libgbm1 libglib2.0-0t64 \
  libnspr4 libnss3 libpango-1.0-0 libx11-6 libxcb1 libxcomposite1 libxdamage1 libxext6 libxfixes3 libxkbcommon0 libxrandr2 \
  && rm -rf /var/lib/apt/lists/*
COPY --from=build /app /app
WORKDIR /app
# stdio MCP server; with no project it starts empty, and list_projects / new_project (sample: true) set one up
ENTRYPOINT ["node", "node_modules/moga-studio/dist/moga.js", "mcp"]
