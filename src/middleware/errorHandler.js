const logger = require("../utils/logger");

// its an error handling middleware because it has 4 parameters
// catches all errors in the app and logs them
const errorHandler = (err, req, res, next) => {
  // logs the full error stack
  // helps with where the error occurred
  logger.error(err.stack);

  res.status(err.status || 500).json({
    message: err.message || "Internal server error",
  });
};

module.exports = errorHandler;
