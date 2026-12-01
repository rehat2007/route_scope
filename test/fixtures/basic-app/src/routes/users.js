import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

router.get('/', listUsers);
router.post('/', requireAuth, createUser);
router.get('/:id', requireAuth, getUser);
router.patch('/:id', requireAuth, updateUser);
router.delete('/:id', deleteUser);
router.get('/:userId', getUser);

export default router;
