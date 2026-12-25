# Build the Linux standalone server on a machine with Node 22 before this step.
# docker build -f deploy/runtime.Dockerfile -t loom-web .next/standalone
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --chown=node:node server.js package.json ./
COPY --chown=node:node .next ./.next
COPY --chown=node:node node_modules ./node_modules
COPY --chown=node:node public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=12s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server.js"]
