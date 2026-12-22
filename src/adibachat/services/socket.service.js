import { Server } from 'socket.io';

let io = null;

export function initSocketServer(httpServer) {
  if (io) return io;
  io = new Server(httpServer, {
    path: '/adibachat/socket.io',
    cors: {
      origin: '*',
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    },
  });

  io.on('connection', (socket) => {
    socket.on('join_pass', (passId) => {
      const code = String(passId || '').trim().toUpperCase();
      if (code) socket.join(`pass:${code}`);
    });

    socket.on('leave_pass', (passId) => {
      const code = String(passId || '').trim().toUpperCase();
      if (code) socket.leave(`pass:${code}`);
    });

    socket.on('join_user', (userId) => {
      const uid = String(userId || '').trim();
      if (uid) socket.join(`user:${uid}`);
    });
  });

  return io;
}

export function emitPassEvent(redemptionId, userId, event, payload) {
  if (!io) return;
  const code = String(redemptionId || '').trim().toUpperCase();
  if (code) io.to(`pass:${code}`).emit(event, payload);
  if (userId) io.to(`user:${String(userId)}`).emit(event, payload);
}
