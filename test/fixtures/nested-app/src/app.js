import express from 'express';
import { requireAuth } from './middleware/auth.js';
import adminRouter from './admin.js';

const app = express();

app.use(express.json());
app.use('/admin', requireAuth, adminRouter);

app.get('/api/orders', requireAuth, listOrders);
app.post('/api/orders', createOrder);
app.route('/api/orders/:id').get(requireAuth, getOrder).delete(requireAuth, deleteOrder);

export default app;
