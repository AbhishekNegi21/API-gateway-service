require("dotenv").config();
const express = require("express");
const cors = require("cors");
const Redis = require("ioredis");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const { RedisStore } = require("rate-limit-redis");
const logger = require("./utils/logger");
const proxy = require("express-http-proxy");
const errorHandler = require("./middleware/errorHandler");

const app = express();
const PORT = process.env.PORT || 3000;

const redisClient = new Redis(process.env.REDIS_URL);

app.use(helmet());
app.use(cors());
app.use(express.json());
app.use((req, res, next) => {
  // custom middleware for logging incoming requests
  logger.info(`Received ${req.method} request to ${req.url}`);
  logger.info(`Request body, ${JSON.stringify(req.body)}`);
  next();
});

// DDOS  protection and rate limiting
const rateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: true,
  legacyHeaders: false,
  // custom handler when rate limit is exceeded
  handler: (req, res) => {
    logger.warn(`Sensitive endpoint rate limit exceeded for IP: ${req.ip}`);
    res.status(429).json({ success: false, message: "Too many requests" });
  },
  store: new RedisStore({
    // connects the rate limiter to the REDIS client
    sendCommand: (...args) => redisClient.call(...args),
  }),
});
app.use(rateLimiter);

// proxy for redirecting api-gateway requests to identity-service endpoint
const proxyOptions = {
  // replaces the path from api-gateway to identity-service
  // converts /v1/* -> /api/*
  proxyReqPathResolver: (req) => {
    return req.originalUrl.replace(/^\/v1/, "/api");
  },
  proxyErrorHandler: (err, res, next) => {
    logger.error(`Proxy error: ${err.message}`);
    res.status(500).json({
      message: "Internal server error",
      error: err.message,
    });
  },
};

// setting up proxy for identity-Service
app.use(
  "/v1/auth",
  proxy(process.env.IDENTITY_SERVICE_URL, {
    ...proxyOptions,
    proxyReqOptDecorator: (proxyreqOpts, srcReq) => {
      // Runs before the request is sent to the Identity Service
      // helps in modifying the outgoing request
      proxyreqOpts.headers["content-type"] = "application/json";
      return proxyreqOpts;
    },
    userResDecorator: (proxyRes, proxyResData, userReq, userRes) => {
      // runs after the identity-service responds
      // helps in inspecting or modifying the response
      logger.info(
        `Response received from Identity Service: ${proxyRes.statusCode}`,
      );
      return proxyResData;
    },
  }),
);

app.use(errorHandler);

// listening to incoming requests
app.listen(PORT, () => {
  logger.info(`API-gateway running on port ${PORT}`);
  logger.info(
    `Identity service running on Url: ${process.env.IDENTITY_SERVICE_URL}`,
  );
  logger.info(`Redis Url: ${process.env.REDIS_URL}`);
});
