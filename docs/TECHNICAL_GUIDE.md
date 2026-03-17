# Vendora — Technical Guide

> A comprehensive reference for engineers working on or integrating with the Vendora secure escrow marketplace backend.

---

## Table of Contents

1. [System Overview](#1-system-overview)
2. [Architecture](#2-architecture)
3. [Folder Structure](#3-folder-structure)
4. [Data Models](#4-data-models)
5. [Escrow Flow (Core Feature)](#5-escrow-flow-core-feature)
6. [Authentication & Authorization](#6-authentication--authorization)
7. [Background Jobs (BullMQ)](#7-background-jobs-bullmq)
8. [Event System](#8-event-system)
9. [Security](#9-security)
10. [API Reference](#10-api-reference)
11. [Environment Configuration](#11-environment-configuration)
12. [Running the Application](#12-running-the-application)
13. [Error Handling](#13-error-handling)

---

## 1. System Overview

Vendora is a **peer-to-peer marketplace** where buyers and sellers transact through a secure escrow system. The platform acts as a trusted intermediary:

- **Buyers** pay into escrow (not directly to sellers).
- **Sellers** receive payment only after the buyer confirms delivery — or after a 7-day auto-release window.
- **No direct buyer → seller payments** are ever possible through the platform.

### Key Design Goals

| Goal                     | Implementation                                               |
| ------------------------ | ------------------------------------------------------------ |
| Tamper-proof escrow      | MongoDB transactions + immutable `EscrowTransaction` records |
| Reliable background jobs | BullMQ + Redis with deterministic job IDs                    |
| Webhook security         | HMAC-SHA512 signature verification on every inbound event    |
| Scalable architecture    | Layered Controller → Service → Database pattern              |
| Observability            | Winston structured logging + Morgan HTTP logs                |

---

## 2. Architecture

```
Client / Paystack Webhook
        │
        ▼
┌───────────────────────────────────────────────────────┐
│                     Express App                        │
│  Middleware Stack:                                     │
│  helmet → cors → [webhook raw body] → express.json()  │
│  → morgan → rate-limiter → routes → errorHandler      │
└──────────────┬────────────────────────────────────────┘
               │
    ┌──────────▼──────────┐
    │     Controllers      │  (thin — only HTTP in/out, <20 lines each)
    └──────────┬──────────┘
               │
    ┌──────────▼──────────┐
    │      Services        │  (all business logic lives here)
    └──────────┬──────────┘
               │
    ┌──────────▼──────────┐
    │   Mongoose Models    │  (MongoDB via Mongoose 9)
    └─────────────────────┘
         │            │
    MongoDB         Redis
  (data store)   (BullMQ jobs)
```

### Layer Responsibilities

| Layer           | Files                  | Responsibility                                          |
| --------------- | ---------------------- | ------------------------------------------------------- |
| **Routes**      | `src/routes/*.js`      | Map HTTP verbs + paths to controllers                   |
| **Controllers** | `src/controllers/*.js` | Parse request, call service, return response            |
| **Services**    | `src/services/*.js`    | Business logic, database operations, external API calls |
| **Models**      | `src/models/*.js`      | Mongoose schemas, enums, indexes                        |
| **Middleware**  | `src/middleware/*.js`  | Auth, validation, rate limiting, error handling         |
| **Jobs**        | `src/jobs/*.js`        | BullMQ queue + worker definitions                       |
| **Events**      | `src/events/*.js`      | EventEmitter for decoupled side-effects (notifications) |
| **Utils**       | `src/utils/*.js`       | Logger, AppError, response helpers, validators          |
| **Config**      | `src/config/*.js`      | Database and Redis connection setup                     |

---

## 3. Folder Structure

```
vendora/
├── src/
│   ├── app.js                  # Express app factory (middleware + routes)
│   ├── server.js               # HTTP server entry point (connects DB, starts BullMQ)
│   ├── config/
│   │   ├── database.js         # MongoDB connection via Mongoose
│   │   └── redis.js            # ioredis client + BullMQ connection factory
│   ├── controllers/            # HTTP request handlers (thin layer)
│   │   ├── authController.js
│   │   ├── userController.js
│   │   ├── productController.js
│   │   ├── orderController.js
│   │   ├── adminController.js
│   │   └── webhookController.js
│   ├── services/               # Business logic
│   │   ├── authService.js
│   │   ├── userService.js
│   │   ├── productService.js
│   │   ├── orderService.js
│   │   ├── escrowService.js    # ← Core escrow engine
│   │   ├── paymentService.js   # Paystack API integration
│   │   ├── adminService.js
│   │   ├── notificationService.js
│   │   └── reviewService.js
│   ├── models/                 # Mongoose schemas
│   │   ├── User.js
│   │   ├── Product.js
│   │   ├── Order.js
│   │   ├── EscrowTransaction.js
│   │   └── Review.js
│   ├── routes/                 # Express routers
│   ├── middleware/
│   │   ├── auth.js             # protect, restrictTo, optionalAuth
│   │   ├── validate.js         # Joi schema validation middleware
│   │   ├── rateLimiter.js      # express-rate-limit configs
│   │   └── errorHandler.js     # Global error handler
│   ├── jobs/
│   │   ├── escrowQueue.js      # BullMQ Queue: enqueue/dequeue auto-release
│   │   └── escrowAutoReleaseJob.js  # BullMQ Worker: processes jobs
│   ├── events/
│   │   ├── eventEmitter.js     # Singleton Node.js EventEmitter
│   │   └── orderEvents.js      # Event listeners → notification triggers
│   └── utils/
│       ├── logger.js           # Winston logger (console + file)
│       ├── apiResponse.js      # Standardized JSON response helpers
│       ├── AppError.js         # Custom operational error class
│       ├── helpers.js          # generateReference, verifyPaystackWebhook, etc.
│       └── validators.js       # Centralized Joi schemas
├── docs/
│   ├── TECHNICAL_GUIDE.md      # This file
│   └── Vendora.postman_collection.json
├── logs/                       # Winston log files (gitignored)
├── .env                        # Local environment variables (gitignored)
├── .env.example                # Environment variable template
└── package.json
```

---

## 4. Data Models

### User

| Field           | Type    | Notes                                                               |
| --------------- | ------- | ------------------------------------------------------------------- |
| `name`          | String  | Display name                                                        |
| `email`         | String  | Unique, lowercase                                                   |
| `password`      | String  | Bcrypt hashed (select: false)                                       |
| `role`          | String  | `user` \| `admin`                                                   |
| `isBanned`      | Boolean | Blocks login when true                                              |
| `payoutDetails` | Object  | `bankName`, `accountNumber`, `accountName`, `paystackRecipientCode` |
| `sellerStats`   | Object  | `totalSales`, `totalRevenue`, `completedOrders`, `avgRating`        |

**Password hashing:** Handled in a Mongoose `pre('save')` async hook using bcrypt (12 salt rounds by default).

### Product

| Field       | Type     | Notes                            |
| ----------- | -------- | -------------------------------- |
| `title`     | String   | 3–200 chars                      |
| `price`     | Number   | In Naira                         |
| `condition` | String   | `NEW` \| `FAIRLY_USED` \| `USED` |
| `status`    | String   | `ACTIVE` \| `SOLD` \| `REMOVED`  |
| `sellerId`  | ObjectId | Ref: User                        |
| `viewCount` | Number   | Incremented on each GET          |

### Order (Escrow State Machine)

The `Order` model drives the entire escrow lifecycle through its `status` field:

```
PENDING_PAYMENT → FUNDS_HELD → SHIPPED → COMPLETED
                                       ↗ (auto-release after 7 days)
                      ↓
                   DISPUTED → REFUNDED  (admin refunds buyer)
                            → COMPLETED (admin releases to seller)
CANCELLED (order cancelled before payment)
```

| Status            | Meaning                                                            |
| ----------------- | ------------------------------------------------------------------ |
| `PENDING_PAYMENT` | Order created, Paystack checkout link sent to buyer                |
| `FUNDS_HELD`      | Paystack `charge.success` webhook received; funds locked in escrow |
| `SHIPPED`         | Seller has marked item as shipped with tracking info               |
| `COMPLETED`       | Escrow released; seller paid out                                   |
| `DISPUTED`        | Buyer raised a dispute; funds frozen pending admin review          |
| `REFUNDED`        | Admin resolved in buyer's favour; Paystack refund initiated        |
| `CANCELLED`       | Order cancelled before payment was made                            |

### EscrowTransaction

Immutable audit record created when funds enter escrow. One record per order.

| Field                   | Type     | Notes                              |
| ----------------------- | -------- | ---------------------------------- |
| `orderId`               | ObjectId | Ref: Order                         |
| `amount`                | Number   | Full order amount (Naira)          |
| `platformFee`           | Number   | e.g., 5% of amount                 |
| `sellerPayout`          | Number   | `amount - platformFee`             |
| `escrowStatus`          | String   | `HELD` \| `RELEASED` \| `REFUNDED` |
| `paymentReference`      | String   | Paystack payment reference         |
| `payoutReference`       | String   | Paystack transfer reference        |
| `releasedBy`            | String   | `buyer` \| `auto` \| `admin`       |
| `heldAt` / `releasedAt` | Date     | Full timestamp audit trail         |

### Review

| Field      | Type     | Notes                                      |
| ---------- | -------- | ------------------------------------------ |
| `sellerId` | ObjectId | Ref: User                                  |
| `buyerId`  | ObjectId | Ref: User                                  |
| `orderId`  | ObjectId | Ref: Order (unique — one review per order) |
| `rating`   | Number   | 1–5                                        |
| `comment`  | String   | Optional                                   |

---

## 5. Escrow Flow (Core Feature)

This is the most critical part of the system. Every step is either atomic (MongoDB transaction) or idempotent.

### Step-by-Step Flow

```
1. BUYER creates order
   POST /api/v1/orders/create { productId }
   ↳ orderService creates Order (status: PENDING_PAYMENT)
   ↳ paymentService.initializePayment() → Paystack checkout URL returned to buyer

2. BUYER completes payment on Paystack
   ↳ Paystack sends POST to /api/v1/webhooks/paystack

3. SERVER verifies webhook
   ↳ HMAC-SHA512 signature check against raw body
   ↳ Responds 200 immediately (Paystack requires fast ACK)

4. SERVER processes charge.success event
   ↳ Finds order by paymentReference (status must be PENDING_PAYMENT)
   ↳ Validates amount matches order amount (tamper check)
   ↳ escrowService.holdFunds() — MongoDB transaction:
       • Order status → FUNDS_HELD
       • EscrowTransaction record created (immutable audit log)
       • autoReleaseAt = now + 7 days
   ↳ BullMQ job enqueued with 7-day delay (jobId: "auto-release-{orderId}")
   ↳ Event emitted: order:funds_held → email notifications sent

5. SELLER marks order as shipped
   POST /api/v1/orders/:id/ship { carrier, trackingNumber }
   ↳ Order status → SHIPPED

6a. BUYER confirms delivery (happy path)
    POST /api/v1/orders/:id/confirm-delivery
    ↳ escrowService.releaseToSeller():
        • Validates buyer identity
        • Paystack transfer initiated to seller's bank account
        • Order status → COMPLETED, EscrowTransaction → RELEASED
        • BullMQ auto-release job cancelled (no longer needed)
        • Seller stats updated ($inc totalSales, totalRevenue)

6b. AUTO-RELEASE (buyer doesn't respond within 7 days)
    ↳ BullMQ worker fires after delay
    ↳ Same escrowService.releaseToSeller() called with releasedBy='auto'
    ↳ Order flagged: wasAutoReleased = true

6c. BUYER opens dispute
    POST /api/v1/orders/:id/dispute { reason }
    ↳ Order status → DISPUTED
    ↳ Admin is notified; BullMQ job NOT cancelled (funds remain frozen)

7. ADMIN resolves dispute
   POST /api/v1/admin/resolve-dispute { orderId, resolution }
   ↳ RELEASE_TO_SELLER: calls escrowService.releaseToSeller()
   ↳ REFUND_BUYER: calls escrowService.refundToBuyer()
       • Paystack refund API called
       • Order status → REFUNDED, EscrowTransaction → REFUNDED

8. BUYER leaves review (only after COMPLETED order)
   POST /api/v1/reviews { sellerId, orderId, rating, comment }
   ↳ Validates buyer participated in that order
   ↳ Seller's avgRating recomputed
```

### Safety Guarantees

| Guarantee                         | How                                                                                   |
| --------------------------------- | ------------------------------------------------------------------------------------- |
| Funds only move via escrowService | No direct DB writes to Order status in any other service                              |
| No double-release                 | `EscrowTransaction.escrowStatus` checked before every release — throws if not `HELD`  |
| Atomic state changes              | `mongoose.startSession()` + `startTransaction()` wraps every escrow operation         |
| Amount tampering detection        | Webhook handler compares `order.amount` vs Paystack's reported amount (±₦1 tolerance) |
| One auto-release per order        | BullMQ job ID is deterministic: `auto-release-{orderId}`                              |
| Webhook replay protection         | Orders must be in `PENDING_PAYMENT` to process `charge.success`                       |

---

## 6. Authentication & Authorization

### JWT Strategy

- Tokens signed with `HS256` using `JWT_SECRET` from `.env`
- Default expiry: `7d` (configurable via `JWT_EXPIRES_IN`)
- Carried in `Authorization: Bearer <token>` header
- No refresh tokens — re-login required after expiry

### Middleware Chain

```
protect              → Extracts & verifies JWT → attaches req.user
restrictTo('admin')  → Checks req.user.role (must run after protect)
optionalAuth         → Attaches user if token present; no error if absent
```

### Additional Checks Inside `protect`

1. User still exists in DB (guards against deleted accounts)
2. `user.isBanned` — banned users get 403
3. `user.changedPasswordAfter(jwt.iat)` — forces re-login if password changed after token issue

### Password Security

- `bcrypt` with configurable salt rounds (default: 12)
- `password` field has `select: false` — never returned in queries unless explicitly selected
- Password comparison exposed via `user.comparePassword(candidatePassword)` instance method

---

## 7. Background Jobs (BullMQ)

### Why BullMQ?

Standard `setTimeout` is lost when the server restarts. BullMQ persists jobs in Redis, ensuring the 7-day auto-release fires even after server restarts.

### Queue: `escrow-auto-release`

| Setting                 | Value                               |
| ----------------------- | ----------------------------------- |
| Job retries             | 3 attempts                          |
| Retry backoff           | Exponential, starting at 60 seconds |
| Completed job retention | Last 100                            |
| Failed job retention    | Last 500                            |

### Job Lifecycle

```
escrowQueue.js (Producer)          escrowAutoReleaseJob.js (Consumer)
──────────────────────────         ──────────────────────────────────
enqueueAutoRelease(orderId)   →    Worker picks up job after delay
  - adds job with 7-day delay       - calls escrowService.releaseToSeller()
  - jobId = "auto-release-{id}"     - releasedBy = 'auto'
  - removes existing job first      - logs result

removeAutoRelease(orderId)    →    Job deleted from queue
  - called when buyer confirms       (no payout happens)
```

### Redis Resilience

The `getBullMQConnection()` factory in `src/config/redis.js` uses a `retryStrategy` that:

- Retries up to 5 times with exponential back-off
- Logs a warning and stops retrying after max attempts
- Allows the rest of the server to function normally without Redis

---

## 8. Event System

Vendora uses Node.js's built-in `EventEmitter` for decoupled notifications. Business logic emits events; notification handlers subscribe independently.

### Events Emitted

| Event                   | Trigger             | Notification Sent                            |
| ----------------------- | ------------------- | -------------------------------------------- |
| `order:created`         | Order created       | Buyer: payment link; Seller: new order alert |
| `order:funds_held`      | Payment confirmed   | Both: escrow confirmation                    |
| `order:shipped`         | Seller ships item   | Buyer: tracking info                         |
| `order:escrow_released` | Delivery confirmed  | Seller: payment sent                         |
| `order:disputed`        | Buyer opens dispute | Admin: dispute alert                         |
| `order:refunded`        | Admin refunds buyer | Buyer: refund confirmation                   |

### Adding New Events

1. Emit from service: `eventEmitter.emit('order:my_event', data)`
2. Add listener in `src/events/orderEvents.js`
3. Call `notificationService.sendEmail()` or any side-effect

---

## 9. Security

### HTTP Security

| Control          | Implementation                                                     |
| ---------------- | ------------------------------------------------------------------ |
| Security headers | `helmet` middleware (CSP, HSTS, X-Frame-Options, etc.)             |
| Rate limiting    | `express-rate-limit`: 100 req/15min globally; stricter on `/auth/` |
| Body size limit  | `express.json({ limit: '10kb' })` — prevents large payload attacks |
| CORS             | Configurable via `ALLOWED_ORIGINS` env var                         |

### Input Validation

All request bodies are validated with **Joi schemas** (`src/utils/validators.js`) before reaching controllers. The `validate(schema)` middleware:

1. Strips unknown fields (`allowUnknown: false`)
2. Returns structured `422 Validation Failed` with per-field errors
3. Logs validation failures as warnings

### Webhook Security

Paystack webhooks use HMAC-SHA512 to sign the request body:

```
Expected signature = HMAC-SHA512(rawBody, PAYSTACK_SECRET_KEY)
```

- The webhook route is registered **before** `express.json()` so the raw body is preserved
- `express.raw()` is applied only to the webhook route to capture raw bytes
- Any request with an invalid or missing signature is rejected with `401`

### Password Security

- Passwords stored as bcrypt hashes (never plaintext)
- `password` field excluded from all queries by default (`select: false`)
- Password change detection invalidates old JWTs

---

## 10. API Reference

**Base URL:** `http://localhost:4000/api/v1`

### Auth

| Method | Path             | Auth   | Description                     |
| ------ | ---------------- | ------ | ------------------------------- |
| POST   | `/auth/register` | None   | Register a new user             |
| POST   | `/auth/login`    | None   | Login, receive JWT              |
| GET    | `/auth/me`       | Bearer | Get current user                |
| POST   | `/auth/logout`   | Bearer | Logout (client-side token drop) |

### Users

| Method | Path                    | Auth   | Description                    |
| ------ | ----------------------- | ------ | ------------------------------ |
| GET    | `/users/profile`        | Bearer | Get own profile                |
| PUT    | `/users/profile`        | Bearer | Update name/phone/avatar       |
| PUT    | `/users/payout-details` | Bearer | Set bank payout info (sellers) |
| GET    | `/users/:id`            | Bearer | Get public seller profile      |

### Products

| Method | Path                     | Auth   | Description                          |
| ------ | ------------------------ | ------ | ------------------------------------ |
| GET    | `/products`              | None   | List products (filter/sort/paginate) |
| GET    | `/products/:id`          | None   | Get single product                   |
| GET    | `/products/user/:userId` | None   | Get all products by a seller         |
| POST   | `/products`              | Bearer | Create a product listing             |
| PUT    | `/products/:id`          | Bearer | Update own listing                   |
| DELETE | `/products/:id`          | Bearer | Remove own listing                   |

**Query params for GET `/products`:** `page`, `limit`, `category`, `condition` (`NEW`/`FAIRLY_USED`/`USED`), `minPrice`, `maxPrice`, `search`, `sortBy` (`price`/`createdAt`/`viewCount`), `sortOrder` (`asc`/`desc`)

### Orders & Escrow

| Method | Path                           | Auth   | Description                               |
| ------ | ------------------------------ | ------ | ----------------------------------------- |
| POST   | `/orders/create`               | Bearer | Create order + get Paystack payment URL   |
| GET    | `/orders/user`                 | Bearer | Get own orders (`?role=buyer\|seller`)    |
| GET    | `/orders/:id`                  | Bearer | Get single order                          |
| POST   | `/orders/:id/ship`             | Bearer | Seller marks order shipped                |
| POST   | `/orders/:id/confirm-delivery` | Bearer | Buyer confirms delivery → releases escrow |
| POST   | `/orders/:id/dispute`          | Bearer | Buyer opens dispute                       |

### Reviews

| Method | Path                        | Auth   | Description                                  |
| ------ | --------------------------- | ------ | -------------------------------------------- |
| POST   | `/reviews`                  | Bearer | Submit review (buyer, completed orders only) |
| GET    | `/reviews/seller/:sellerId` | None   | Get seller's public reviews                  |

### Admin _(role: admin required)_

| Method | Path                     | Auth  | Description                         |
| ------ | ------------------------ | ----- | ----------------------------------- |
| GET    | `/admin/stats`           | Admin | Dashboard: user/order/revenue stats |
| GET    | `/admin/orders`          | Admin | All orders (filterable by status)   |
| GET    | `/admin/disputes`        | Admin | All disputed orders                 |
| POST   | `/admin/resolve-dispute` | Admin | Resolve dispute (refund or release) |
| POST   | `/admin/users/:id/ban`   | Admin | Ban a user                          |
| POST   | `/admin/users/:id/unban` | Admin | Unban a user                        |

### Webhooks

| Method | Path                 | Auth     | Description            |
| ------ | -------------------- | -------- | ---------------------- |
| POST   | `/webhooks/paystack` | HMAC Sig | Paystack event handler |

**Supported Paystack events:** `charge.success`, `transfer.success`, `transfer.failed`, `transfer.reversed`, `refund.processed`

---

## 11. Environment Configuration

Copy `.env.example` to `.env` and fill in your values:

| Variable                | Required | Default          | Description                                                       |
| ----------------------- | -------- | ---------------- | ----------------------------------------------------------------- |
| `NODE_ENV`              | No       | `development`    | `development` or `production`                                     |
| `PORT`                  | No       | `5000`           | HTTP port (use `4000` on macOS to avoid AirPlay conflict on 5000) |
| `MONGODB_URI`           | **Yes**  | —                | MongoDB connection string                                         |
| `REDIS_HOST`            | No       | `127.0.0.1`      | Redis host for BullMQ                                             |
| `REDIS_PORT`            | No       | `6379`           | Redis port                                                        |
| `REDIS_PASSWORD`        | No       | —                | Redis auth password                                               |
| `JWT_SECRET`            | **Yes**  | —                | Min 64 chars random string                                        |
| `JWT_EXPIRES_IN`        | No       | `7d`             | JWT expiry (e.g., `1d`, `7d`, `30d`)                              |
| `BCRYPT_SALT_ROUNDS`    | No       | `12`             | Higher = slower hash (10–14 recommended)                          |
| `PAYSTACK_SECRET_KEY`   | **Yes**  | —                | `sk_test_...` or `sk_live_...`                                    |
| `PAYSTACK_PUBLIC_KEY`   | **Yes**  | —                | `pk_test_...` or `pk_live_...`                                    |
| `PAYSTACK_CALLBACK_URL` | No       | —                | Frontend payment callback URL                                     |
| `PLATFORM_FEE_PERCENT`  | No       | `5`              | Platform fee deducted before seller payout                        |
| `AUTO_RELEASE_DAYS`     | No       | `7`              | Days before auto-release fires                                    |
| `EMAIL_HOST`            | No       | —                | SMTP host (use Ethereal for testing)                              |
| `EMAIL_PORT`            | No       | `587`            | SMTP port                                                         |
| `EMAIL_USER`            | No       | —                | SMTP username                                                     |
| `EMAIL_PASSWORD`        | No       | —                | SMTP password                                                     |
| `EMAIL_FROM`            | No       | —                | From address for outbound emails                                  |
| `ALLOWED_ORIGINS`       | No       | `localhost:3000` | Comma-separated CORS allowed origins                              |
| `LOG_LEVEL`             | No       | `info`           | Winston log level (`debug`/`info`/`warn`/`error`)                 |

---

## 12. Running the Application

### Prerequisites

- Node.js 18+
- MongoDB (local or Atlas)
- Redis (required for background jobs)

### Local Development

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example .env
# Edit .env with your values (especially PAYSTACK keys and JWT_SECRET)

# 3. Start MongoDB
mongod

# 4. Start Redis
redis-server

# 5. Run with hot-reload
npm run dev
# → Server on http://localhost:4000
```

### Production

```bash
npm start

# Recommended: PM2 for process management
pm2 start src/server.js --name vendora-api
pm2 save && pm2 startup
```

### Health Check

```
GET http://localhost:4000/health
→ 200 { success: true, message: "Vendora API is running.", timestamp, environment }
```

---

## 13. Error Handling

### AppError Class

All operational errors extend `AppError`:

```js
throw new AppError("Product not found.", 404);
```

`isOperational: true` distinguishes expected errors from unexpected bugs.

### Global Error Response Format

```json
{
  "success": false,
  "message": "Human-readable error message",
  "errors": [{ "field": "email", "message": "must be a valid email" }],
  "stack": "..." // only in NODE_ENV=development
}
```

### Mongoose Error Mapping

| Mongoose Error          | HTTP Status | Scenario                                  |
| ----------------------- | ----------- | ----------------------------------------- |
| `CastError`             | 400         | Invalid MongoDB ObjectId in URL           |
| `ValidationError`       | 422         | Schema validation failure                 |
| Duplicate key (`11000`) | 409         | Unique constraint (e.g., duplicate email) |

### Process-Level Safety

`server.js` listens for `unhandledRejection` and `uncaughtException`, logs them at `[fatal]` level, and gracefully shuts down (allowing PM2 to restart the process).
