import { SupportTicket } from '../models/SupportTicket.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

// POST /v1/support/tickets
export const createTicket = asyncHandler(async (req, res) => {
  const { subject, type, message, kind, name, ref } = req.body;
  if (!subject || !message) throw new ApiError(400, 'Subject and message are required');

  const ticketId = `TCK-${Date.now().toString().slice(-4)}`;
  const ticket = await SupportTicket.create({
    ticketId,
    subject: subject.trim(),
    type: type || 'other',
    priority: 'normal',
    status: 'open',
    from: {
      kind: kind || 'customer',
      name: name || 'User',
      ref: ref || req.userId || '',
      extra: '',
    },
    messages: [
      {
        from: 'user',
        text: message.trim(),
        time: new Date(),
      },
    ],
  });

  res.status(201).json({ success: true, message: 'Ticket created', ticket });
});

// GET /v1/support/tickets/me
export const getMyTickets = asyncHandler(async (req, res) => {
  const tickets = await SupportTicket.find({
    'from.ref': req.userId,
  }).sort({ createdAt: -1 });

  res.json({ success: true, tickets });
});

// GET /v1/admin/tickets
export const adminListTickets = asyncHandler(async (req, res) => {
  const { status } = req.query;
  const filter = {};
  if (status && status !== 'all') filter.status = status;

  const tickets = await SupportTicket.find(filter).sort({ createdAt: -1 }).limit(100);
  res.json({ success: true, tickets });
});

// POST /v1/admin/tickets/:id/reply
export const adminReplyTicket = asyncHandler(async (req, res) => {
  const { text, status } = req.body;
  if (!text) throw new ApiError(400, 'Reply text is required');

  const ticket = await SupportTicket.findOne({
    $or: [{ ticketId: req.params.id }, { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }],
  });

  if (!ticket) throw new ApiError(404, 'Ticket not found');

  ticket.messages.push({
    from: 'admin',
    text: text.trim(),
    time: new Date(),
  });

  if (status && ['open', 'in_progress', 'resolved', 'closed'].includes(status)) {
    ticket.status = status;
  } else {
    ticket.status = 'in_progress';
  }

  await ticket.save();
  res.json({ success: true, message: 'Reply sent', ticket });
});

// PATCH /v1/admin/tickets/:id
export const adminUpdateTicket = asyncHandler(async (req, res) => {
  const { priority, status } = req.body;
  const ticket = await SupportTicket.findOne({
    $or: [{ ticketId: req.params.id }, { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }],
  });
  if (!ticket) throw new ApiError(404, 'Ticket not found');

  if (priority && ['low', 'normal', 'high', 'urgent'].includes(priority)) {
    ticket.priority = priority;
  }
  if (status && ['open', 'in_progress', 'resolved', 'closed'].includes(status)) {
    ticket.status = status;
  }
  await ticket.save();
  res.json({ success: true, message: 'Ticket updated', ticket });
});
