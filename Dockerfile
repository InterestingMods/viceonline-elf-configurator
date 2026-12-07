FROM node:22-alpine
WORKDIR /app
COPY --chown=node:node package.json ./
COPY --chown=node:node src ./src
COPY --chown=node:node public ./public
USER node
ENV VICE_CONFIGURATOR_BIND=0.0.0.0
ENV VICE_CONFIGURATOR_PORT=8790
EXPOSE 8790/tcp
CMD ["node", "src/server.mjs"]
