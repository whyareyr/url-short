'use strict';
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const config = require('./config');
const httpLogger = require('./middleware/httpLogger');
const { metricsMiddleware } = require('./metrics');
const v1Routes = require('./routes/v1.routes');
const redirectRoutes = require('./routes/redirect.routes');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const app = express();

app.disable('x-powered-by');
if (config.trustProxy) app.set('trust proxy', 1);

app.use(helmet());
app.use(
  cors({
    origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(','),
  })
);
app.use(express.json({ limit: '10kb' }));
app.use(httpLogger);
app.use(metricsMiddleware);

app.get('/', (req, res) =>
  res.json({
    service: 'url-shortener',
    docs: '/api/v1/health',
    shorten: 'POST /api/v1/shorten',
  })
);

app.use('/api/v1', v1Routes);
app.use('/', redirectRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
