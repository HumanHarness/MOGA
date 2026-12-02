# MOGA's MCP server in a container: `docker build -t moga . && docker run -i --rm moga`.
# The Playwright image brings Node and the Chromium that renders frames; ffmpeg encodes MP4s.
FROM mcr.microsoft.com/playwright:v1.63.0-noble
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --prod=false --ignore-scripts
COPY . .
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
# stdio MCP server; with no project it starts empty, and list_projects / new_project (sample: true) set one up
ENTRYPOINT ["node", "cli/moga.ts", "mcp"]
