import express from 'express';
import usersRouter from './routes/users.js';
import healthRouter from './routes/health.js';

const app = express();

app.use(express.json());
app.use('/health', healthRouter);
app.use('/api/users', usersRouter);

app.get('/', (req, res) => res.send('ok'));

export default app;
