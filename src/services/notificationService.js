/**
 * Notification Service — Email Notifications
 *
 * Uses Nodemailer to send transactional emails for order lifecycle events.
 * In production, swap the transporter for SendGrid, Mailgun, or AWS SES.
 */
const nodemailer = require('nodemailer');
const logger = require('../utils/logger');

/**
 * Create a reusable Nodemailer transporter
 */
const createTransporter = () => {
  if (process.env.NODE_ENV === 'production') {
    // Production: use SMTP relay (configure via env vars)
    return nodemailer.createTransport({
      host: process.env.EMAIL_HOST,
      port: parseInt(process.env.EMAIL_PORT || '587', 10),
      secure: process.env.EMAIL_SECURE === 'true',
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASSWORD,
      },
    });
  }

  // Development: use Ethereal (or Mailtrap)
  return nodemailer.createTransport({
    host: process.env.EMAIL_HOST || 'smtp.ethereal.email',
    port: parseInt(process.env.EMAIL_PORT || '587', 10),
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASSWORD,
    },
  });
};

/**
 * Send an email
 * @param {{ to, subject, html, text }} options
 */
const sendEmail = async ({ to, subject, html, text }) => {
  try {
    const transporter = createTransporter();
    const info = await transporter.sendMail({
      from: `"Vendora" <${process.env.EMAIL_FROM || 'noreply@vendora.com'}>`,
      to,
      subject,
      text: text || '',
      html: html || '',
    });
    logger.info(`Email sent to ${to}: ${info.messageId}`);
    return info;
  } catch (err) {
    // Log but don't throw — email failures should not break the transaction flow
    logger.error(`Failed to send email to ${to}: ${err.message}`);
  }
};

// ─── Email Templates ──────────────────────────────────────────────────────────

const sendOrderCreatedEmail = async (buyer, seller, order, product) => {
  await Promise.all([
    sendEmail({
      to: buyer.email,
      subject: `Order Confirmed — ${product?.title || 'Your Purchase'}`,
      html: `<h2>Order Placed Successfully</h2>
             <p>Hi ${buyer.name},</p>
             <p>Your order <strong>#${order._id}</strong> has been placed. Please complete your payment to proceed.</p>
             <p><strong>Amount:</strong> ₦${order.amount.toLocaleString()}</p>`,
    }),
    sendEmail({
      to: seller.email,
      subject: `New Order Received — ${product?.title || 'Your Listing'}`,
      html: `<h2>You Have a New Order!</h2>
             <p>Hi ${seller.name},</p>
             <p>Order <strong>#${order._id}</strong> has been placed for your product. Payment is being processed.</p>`,
    }),
  ]);
};

const sendFundsHeldEmail = async (seller, order) => {
  await sendEmail({
    to: seller.email,
    subject: `Funds Secured — Please Ship Order #${order._id}`,
    html: `<h2>Payment Received — Ship Your Item</h2>
           <p>Hi ${seller.name},</p>
           <p>Payment for order <strong>#${order._id}</strong> has been received and is securely held in escrow.</p>
           <p>Please ship the item and mark the order as shipped on the platform.</p>
           <p><strong>Amount in Escrow:</strong> ₦${order.amount.toLocaleString()}</p>
           <p>Funds will be released to you once the buyer confirms delivery.</p>`,
  });
};

const sendItemShippedEmail = async (buyer, order) => {
  await sendEmail({
    to: buyer.email,
    subject: `Your Item Has Been Shipped — Order #${order._id}`,
    html: `<h2>Item Shipped!</h2>
           <p>Hi ${buyer.name},</p>
           <p>The seller has shipped your order <strong>#${order._id}</strong>.</p>
           ${order.shippingInfo?.trackingNumber ? `<p><strong>Tracking Number:</strong> ${order.shippingInfo.trackingNumber} (${order.shippingInfo.carrier || 'Carrier'})</p>` : ''}
           <p>Once you receive the item, please confirm delivery on the platform to release payment to the seller.</p>`,
  });
};

const sendEscrowReleasedEmail = async (seller, order, escrowTxn) => {
  await sendEmail({
    to: seller.email,
    subject: `Payment Released — Order #${order._id}`,
    html: `<h2>Your Payment Has Been Released!</h2>
           <p>Hi ${seller.name},</p>
           <p>The buyer has confirmed delivery for order <strong>#${order._id}</strong>.</p>
           <p><strong>Amount Transferred:</strong> ₦${escrowTxn?.sellerPayout?.toLocaleString() || order.amount.toLocaleString()}</p>
           <p>The funds will reflect in your bank account within 1-3 business days.</p>`,
  });
};

const sendDisputeOpenedEmail = async (buyer, seller, order) => {
  await Promise.all([
    sendEmail({
      to: buyer.email,
      subject: `Dispute Received — Order #${order._id}`,
      html: `<h2>Your Dispute Has Been Received</h2>
             <p>Hi ${buyer.name},</p>
             <p>Your dispute for order <strong>#${order._id}</strong> has been logged. Our team will review it within 24-48 hours.</p>`,
    }),
    sendEmail({
      to: seller.email,
      subject: `Dispute Opened on Your Order #${order._id}`,
      html: `<h2>A Buyer Has Opened a Dispute</h2>
             <p>Hi ${seller.name},</p>
             <p>The buyer has opened a dispute for order <strong>#${order._id}</strong>. Our team will contact you for further details.</p>`,
    }),
  ]);
};

const sendRefundEmail = async (buyer, order) => {
  await sendEmail({
    to: buyer.email,
    subject: `Refund Initiated — Order #${order._id}`,
    html: `<h2>Refund Processed</h2>
           <p>Hi ${buyer.name},</p>
           <p>A refund of <strong>₦${order.amount.toLocaleString()}</strong> has been initiated for order <strong>#${order._id}</strong>.</p>
           <p>The funds will reflect in your original payment method within 3-5 business days.</p>`,
  });
};

module.exports = {
  sendEmail,
  sendOrderCreatedEmail,
  sendFundsHeldEmail,
  sendItemShippedEmail,
  sendEscrowReleasedEmail,
  sendDisputeOpenedEmail,
  sendRefundEmail,
};

