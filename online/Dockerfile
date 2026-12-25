# docker build -t online . && docker run -d --restart=always --env-file .env -e HOST=0.0.0.0 \
#   -p 127.0.0.1:8790:8790 -v online-data:/data --memory=256m online
FROM node:24-alpine
WORKDIR /app
COPY *.mjs sdk.js ./
RUN mkdir /data && chown node:node /data
ENV DATA_DIR=/data
VOLUME /data
USER node
CMD ["node", "server.mjs"]
