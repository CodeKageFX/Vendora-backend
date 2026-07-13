# Vendora

Vendora is your campus marketplace, making it super simple and safe for students to buy and sell items within their university. It takes care of secure payments by holding funds until delivery is confirmed, so you can buy and sell with peace of mind.

## System Architecture / Design

This diagram outlines the high-level components of the Vendora backend and how they interact to provide the marketplace functionality.

```mermaid
flowchart LR
    Frontend["Web / Mobile Client"] --> NodeAPIServer["Node.js Express API Server"]

    subgraph Backend Services
        NodeAPIServer -- "Reads/Writes" --> MongoDB[("MongoDB Database")]
        NodeAPIServer -- "Enqueues / Consumes" --> RedisCache[("Redis (BullMQ, Cache)")]
        NodeAPIServer -- "HTTP API" --> PaymentGateway["Payment Gateway (ALATPay / Paystack)"]
        NodeAPIServer -- "SMTP" --> EmailService["Email Service (Nodemailer)"]
    end

    PaymentGateway -- "Webhooks" --> NodeAPIServer
    RedisCache -- "Worker Process" --> EscrowWorker["Escrow Auto-Release Worker"]
    EscrowWorker --> NodeAPIServer
```

## Features

Here's a look at what Vendora offers:

*   **User Management & Authentication**: Secure registration and login for students, complete with role-based access for administrators.
*   **University-Specific Listings**: Products are 'school-locked', meaning buyers only see items listed by sellers within their own university. This creates a focused, local campus marketplace experience.
*   **Product Catalog**: Sellers can easily create, update, and manage their product listings, including all the details like price, description, images, and item condition.
*   **Escrow-Backed Order System**: Our core offering. Buyer payments are held securely in escrow and are only released to the seller once the buyer confirms delivery. This protects both parties.
*   **Automated Escrow Auto-Release**: To keep things moving, background jobs automatically release funds to sellers after a grace period (e.g., 7 days) if buyers don't manually confirm delivery and haven't opened a dispute.
*   **Dispute Resolution**: If an issue comes up, buyers can easily raise a dispute. Admins then review the case and decide to either refund the buyer or release the funds to the seller.
*   **Seller Payouts**: Sellers can register their local bank details to receive payouts directly once orders are successfully completed.
*   **Reviews & Ratings**: Buyers can leave reviews for sellers after a transaction, helping build trust and a transparent community.
*   **Admin Dashboard**: Administrators have dedicated tools to manage users (ban/unban accounts), oversee all orders, and handle dispute resolutions efficiently.

### Feature Workflow: User Registration and Login

This sequence diagram illustrates the typical flow for a user registering an account and subsequently logging in.

```mermaid
sequenceDiagram
    actor User
    participant Frontend
    participant API as "Node.js API"
    participant DB as "MongoDB"
    participant UnivService as "University Service"

    User->>Frontend: Enters Registration Details
    Frontend->>API: POST /api/v1/auth/register (payload)
    API->>UnivService: Validate universityId (if provided)
    UnivService->>API: Returns validation status
    API->>DB: Check if email exists
    DB-->>API: (No existing user)
    API->>API: Hash Password
    API->>DB: Create New User Record
    DB-->>API: New User Created
    API->>API: Generate JWT Token
    API-->>Frontend: 201 Created (User, Token)
    Frontend->>User: Account Created, Logged In

    User->>Frontend: Enters Login Credentials
    Frontend->>API: POST /api/v1/auth/login (email, password)
    API->>DB: Fetch User by Email (+password)
    DB-->>API: User Record
    API->>API: Compare Passwords (bcrypt)
    API->>API: Check Ban Status
    API->>API: Generate JWT Token
    API-->>Frontend: 200 OK (User, Token)
    Frontend->>User: Logged In Successfully
```

### Feature Workflow: Escrow-Backed Order Lifecycle

This diagram shows the journey of an order, from creation and payment to the eventual release of funds or a refund, all secured by the escrow system.

```mermaid
sequenceDiagram
    actor Buyer
    actor Seller
    participant Frontend
    participant API as "Node.js API"
    participant PaymentGateway as "ALATPay"
    participant OrderDB as "Order (MongoDB)"
    participant EscrowDB as "EscrowTxn (MongoDB)"
    participant EscrowQueue as "Escrow Queue (Redis)"
    participant EscrowWorker as "Auto-Release Worker"

    Buyer->>Frontend: Browse products, selects one
    Frontend->>API: POST /api/v1/orders/create (productId)
    API->>OrderDB: Validate product & seller
    OrderDB-->>API: Product details
    API->>OrderDB: Create Order (PENDING_PAYMENT)
    API->>PaymentGateway: Create Virtual Account
    PaymentGateway-->>API: Virtual Account Details (account, bank, ref)
    API->>OrderDB: Update Order (paymentReference, VA details)
    OrderDB-->>API: Updated Order
    API-->>Frontend: 201 Created (Order, VA details)
    Frontend->>Buyer: Shows VA details for payment

    Buyer->>PaymentGateway: Transfers funds to VA
    PaymentGateway->>API: Webhook POST /api/v1/webhooks/payments (rawBody, signature)
    API->>API: Verify Webhook Signature
    API->>OrderDB: Find Order by paymentReference (PENDING_PAYMENT)
    API->>API: Calculate platform fees
    API->>OrderDB: Update Order (FUNDS_HELD, platformFee, autoReleaseAt)
    API->>EscrowDB: Create EscrowTransaction (HELD)
    API->>EscrowQueue: Enqueue auto-release job (7-day delay)
    OrderDB-->>API: Order updated
    EscrowDB-->>API: Escrow created
    EscrowQueue-->>API: Job enqueued
    API-->>PaymentGateway: 200 OK
    API->>Seller: (Email) Funds held, please ship!

    Seller->>Frontend: Mark Order as Shipped
    Frontend->>API: POST /api/v1/orders/:id/ship (trackingInfo)
    API->>OrderDB: Update Order (SHIPPED, shippingInfo)
    OrderDB-->>API: Updated Order
    API-->>Frontend: 200 OK
    API->>Buyer: (Email) Item shipped!

    alt Buyer Confirms Delivery (Before Auto-Release)
        Buyer->>Frontend: Confirm Delivery
        Frontend->>API: POST /api/v1/orders/:id/confirm-delivery
        API->>OrderDB: Find Order (SHIPPED)
        API->>EscrowDB: Find Escrow (HELD)
        API->>API: Get Seller Payout Details
        API->>PaymentGateway: Initiate Transfer to Seller
        PaymentGateway-->>API: Transfer Confirmation
        API->>EscrowDB: Update EscrowTransaction (RELEASED)
        API->>OrderDB: Update Order (COMPLETED)
        API->>EscrowQueue: Remove auto-release job
        API->>OrderDB: Update Seller Stats
        API-->>Frontend: 200 OK
        API->>Seller: (Email) Funds released!
    else Auto-Release After Delay (No Buyer Confirmation)
        EscrowQueue->>EscrowWorker: Job fires after delay
        EscrowWorker->>OrderDB: Fetch Order (SHIPPED or FUNDS_HELD)
        EscrowWorker->>EscrowDB: Fetch Escrow (HELD)
        EscrowWorker->>API: Call escrowService.releaseToSeller (as 'auto')
        API->>PaymentGateway: Initiate Transfer to Seller
        PaymentGateway-->>API: Transfer Confirmation
        API->>EscrowDB: Update EscrowTransaction (RELEASED)
        API->>OrderDB: Update Order (COMPLETED, wasAutoReleased=true)
        API->>OrderDB: Update Seller Stats
        API->>Seller: (Email) Funds released (auto)!
    else Buyer Opens Dispute
        Buyer->>Frontend: Open Dispute (reason)
        Frontend->>API: POST /api/v1/orders/:id/dispute
        API->>OrderDB: Update Order (DISPUTED, disputeReason)
        API-->>Frontend: 200 OK
        API->>Admin: (Email) New dispute for Order #id!
        API->>Seller: (Email) Dispute opened!
        loop Admin Resolves Dispute
            actor Admin
            Admin->>API: POST /api/v1/admin/resolve-dispute
            API->>API: (Escrow Service) Refund to Buyer OR Release to Seller
            API->>PaymentGateway: Initiate Refund OR Initiate Transfer
            API->>EscrowDB: Update Escrow (REFUNDED or RELEASED)
            API->>OrderDB: Update Order (REFUNDED or COMPLETED)
            API-->>Admin: 200 OK
        end
    end
```

### Feature Workflow: Automated Escrow Release Job

This flowchart details the logic executed by the BullMQ worker responsible for automatically releasing escrow funds.

```mermaid
flowchart TD
    A[Escrow Auto-Release Job Enqueued] --> B{Job Processed by Worker};
    B --> C{Fetch Order State};
    C --> D{Order exists?};
    D -- No --> E[Log Warning: Order Not Found];
    D -- Yes --> F{Order Status is FUNDS_HELD or SHIPPED?};
    F -- No --> G[Log Info: Order already handled (e.g., DELIVERED, COMPLETED, DISPUTED)];
    F -- Yes --> H[Call escrowService.releaseToSeller (releasedBy: 'auto')];
    H --> I[Log Success: Auto-Release Complete];
    E & G & I --> J[Job Finished];
```

## Installation

To get Vendora up and running on your local machine, follow these steps:

1.  **Clone the Repository**:
    ```bash
    git clone git@github.com:CampuzTrade/CampuzTrade-backend.git
    cd CampuzTrade-backend
    ```

2.  **Install Dependencies**:
    ```bash
    npm install
    ```

3.  **Set up Environment Variables**:
    Create a `.env` file in the root directory by copying `.env.example`.
    ```bash
    cp .env.example .env
    ```
    Update the values in `.env` with your actual configurations for MongoDB, Redis, JWT secret, Paystack/ALATPay keys, and email settings.

    ```
    # ─── Application ─────────────────────────────────────────────────────────────
    NODE_ENV=development
    PORT=5000

    # ─── MongoDB ──────────────────────────────────────────────────────────────────
    MONGODB_URI=mongodb://localhost:27017/vendora

    # ─── Redis (BullMQ background jobs) ──────────────────────────────────────────
    REDIS_HOST=127.0.0.1
    REDIS_PORT=6379
    # REDIS_PASSWORD=your_redis_password

    # ─── JWT ─────────────────────────────────────────────────────────────────────
    JWT_SECRET=change_this_to_a_long_random_secret_at_least_64_chars
    JWT_EXPIRES_IN=7d

    # ─── Password Hashing ─────────────────────────────────────────────────────────
    BCRYPT_SALT_ROUNDS=12

    # ─── Paystack (for seller payouts) ─────────────────────────────────────────────────
    PAYSTACK_SECRET_KEY=sk_test_your_paystack_secret_key_here
    PAYSTACK_PUBLIC_KEY=pk_test_your_paystack_public_key_here

    # ─── ALATPay (for virtual accounts) ─────────────────────────────────────────────────
    ALATPAY_BASE_URL=https://api.alatpay.ng
    ALATPAY_API_KEY=your_alatpay_api_key_here
    ALATPAY_WEBHOOK_SECRET=your_alatpay_webhook_secret_here
    ALATPAY_BUSINESS_ID=your_alatpay_business_id_here

    # ─── Escrow Settings ─────────────────────────────────────────────────────────
    PLATFORM_FEE_PERCENT=5
    AUTO_RELEASE_DAYS=7

    # ─── Email (Nodemailer) ───────────────────────────────────────────────────────
    EMAIL_HOST=smtp.ethereal.email
    EMAIL_PORT=587
    EMAIL_SECURE=false
    EMAIL_USER=your_email@ethereal.email
    EMAIL_PASSWORD=your_email_password
    EMAIL_FROM=noreply@vendora.com

    # ─── CORS ─────────────────────────────────────────────────────────────────────
    ALLOWED_ORIGINS=http://localhost:3000,https://yourfrontend.com

    # ─── Logging ──────────────────────────────────────────────────────────────────
    LOG_LEVEL=info
    ```

4.  **Start Dockerized Services (MongoDB & Redis)**:
    Ensure Docker is running on your machine, then execute:
    ```bash
    docker-compose up -d
    ```
    This will start MongoDB (on port `27017`) and Redis (on port `6379`).

5.  **Seed Initial Data (Optional)**:
    If you want to populate the database with some initial university data, run:
    ```bash
    node src/utils/seedUniversities.js
    ```

6.  **Start the Server**:
    For development with hot-reloads:
    ```bash
    npm run dev
    ```
    For production:
    ```bash
    npm start
    ```

The API should now be running on the port specified in your `.env` file (default `5000`). You can access it at `http://localhost:5000`.

## Usage

Once the server is running, you can interact with the API using a tool like Postman, Insomnia, or by integrating it with a frontend application.

The primary entry point for the API is `/api/v1`.

### Health Check

You can verify the API is running by hitting the health check endpoint:

```bash
curl http://localhost:5000/health
```

**Response**:
```json
{
  "success": true,
  "message": "Vendora API is running.",
  "timestamp": "2024-07-30T10:00:00.000Z",
  "environment": "development"
}
```

## Technologies Used

| Technology         | Description                                        |
| :----------------- | :------------------------------------------------- |
| **Node.js**        | JavaScript runtime for backend execution.          |
| **Express.js**     | Fast, unopinionated, minimalist web framework for Node.js. |
| **MongoDB**        | NoSQL database for flexible data storage.          |
| **Mongoose**       | MongoDB object modeling for Node.js.               |
| **BullMQ**         | Robust queueing system for Node.js, built on Redis. |
| **Redis**          | In-memory data store for caching and message brokering. |
| **Joi**            | Schema description language and data validator.    |
| **JSON Web Tokens (JWT)** | Securely transmits information between parties as a JSON object. |
| **Bcrypt.js**      | Library for hashing passwords.                     |
| **Nodemailer**     | Module for sending emails from Node.js applications. |
| **ALATPay API**    | Payment gateway for virtual account creation and payment processing. |
| **Paystack API**   | Payment gateway for seller payouts and refunds.    |
| **Helmet**         | Secures Express apps by setting various HTTP headers. |
| **CORS**           | Middleware for enabling Cross-Origin Resource Sharing. |
| **Morgan**         | HTTP request logger middleware for Node.js.        |
| **Winston**        | Versatile logging library for Node.js.             |
| **Axios**          | Promise-based HTTP client for the browser and Node.js. |
| **Nodemon**        | Utility that monitors for changes in your Node.js application and automatically restarts the server. |
| **Docker Compose** | Tool for defining and running multi-container Docker applications. |

## API Documentation

All endpoints are prefixed with `/api/v1`.

### Authentication

*   All protected routes require a JWT token in the `Authorization` header: `Bearer YOUR_TOKEN_HERE`.
*   Admin routes additionally require the authenticated user to have the `admin` role.

#### POST /api/v1/auth/register
**Description**: Registers a new user account.
**Request**:
```json
{
  "name": "Jane Doe",
  "email": "jane.doe@example.com",
  "password": "Password123",
  "phone": "+2348012345678",
  "universityId": "60d0fe4f34651a001c3d1b2a"
}
```
**Response**:
```json
{
  "success": true,
  "message": "Account created successfully.",
  "data": {
    "user": {
      "_id": "60d0fe4f34651a001c3d1b2a",
      "name": "Jane Doe",
      "email": "jane.doe@example.com",
      "universityId": "60d0fe4f34651a001c3d1b2a",
      "role": "user",
      "verified": false,
      "isBanned": false,
      "createdAt": "2023-01-01T12:00:00.000Z",
      "updatedAt": "2023-01-01T12:00:00.000Z"
    },
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  }
}
```
**Errors**:
- 409: An account with this email already exists.
- 422: Validation failed (e.g., invalid email, weak password).

#### POST /api/v1/auth/login
**Description**: Logs in a user and returns a JWT token.
**Request**:
```json
{
  "email": "jane.doe@example.com",
  "password": "Password123"
}
```
**Response**:
```json
{
  "success": true,
  "message": "Logged in successfully.",
  "data": {
    "user": {
      "_id": "60d0fe4f34651a001c3d1b2a",
      "name": "Jane Doe",
      "email": "jane.doe@example.com",
      "role": "user",
      "isBanned": false
    },
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  }
}
```
**Errors**:
- 401: Invalid email or password.
- 403: Your account has been suspended.

#### POST /api/v1/auth/logout
**Description**: Logs out the authenticated user. (For stateless JWTs, this means discarding the token on the client side).
**Authentication**: Required
**Request**: (Empty body)
**Response**:
```json
{
  "success": true,
  "message": "Logged out successfully.",
  "data": null
}
```

#### GET /api/v1/auth/me
**Description**: Retrieves the profile of the currently authenticated user.
**Authentication**: Required
**Request**: (No body)
**Response**:
```json
{
  "success": true,
  "message": "Profile fetched successfully.",
  "data": {
    "user": {
      "_id": "60d0fe4f34651a001c3d1b2a",
      "name": "Jane Doe",
      "email": "jane.doe@example.com",
      "phone": "+2348012345678",
      "universityId": {
        "_id": "60d0fe4f34651a001c3d1b2c",
        "name": "University of Lagos"
      },
      "role": "user",
      "verified": false,
      "isBanned": false,
      "payoutDetails": {
        "bankName": "First Bank",
        "accountNumber": "0123456789",
        "accountName": "Jane Doe"
      },
      "sellerStats": {
        "totalSales": 5,
        "totalRevenue": 150000,
        "completedOrders": 5,
        "disputedOrders": 0,
        "averageRating": 4.5,
        "totalReviews": 2
      },
      "rating": 4.5,
      "createdAt": "2023-01-01T12:00:00.000Z",
      "updatedAt": "2023-01-01T12:00:00.000Z",
      "hasPayoutDetails": true,
      "joined": "2023-01-01T12:00:00.000Z"
    }
  }
}
```
**Errors**:
- 401: Authentication required / Invalid token.
- 404: User not found.

### Users

#### GET /api/v1/users/profile
**Description**: Retrieves the profile of the currently authenticated user.
**Authentication**: Required
**Request**: (No body)
**Response**:
```json
{
  "success": true,
  "message": "Success",
  "data": {
    "user": {
      "_id": "60d0fe4f34651a001c3d1b2a",
      "name": "Jane Doe",
      "email": "jane.doe@example.com",
      "phone": "+2348012345678",
      "universityId": "60d0fe4f34651a001c3d1b2c",
      "profilePicture": "https://example.com/jane.jpg",
      "role": "user",
      "isBanned": false,
      "payoutDetails": {
        "bankName": "Wema Bank",
        "accountNumber": "0123456789",
        "accountName": "Jane Doe"
      },
      "sellerStats": {
        "totalSales": 5,
        "totalRevenue": 150000,
        "completedOrders": 5,
        "disputedOrders": 0,
        "averageRating": 4.5,
        "totalReviews": 2
      },
      "rating": 4.5,
      "createdAt": "2023-01-01T12:00:00.000Z",
      "updatedAt": "2023-01-01T12:00:00.000Z",
      "hasPayoutDetails": true,
      "joined": "2023-01-01T12:00:00.000Z"
    }
  }
}
```
**Errors**:
- 401: Authentication required / Invalid token.
- 404: User not found.

#### PUT /api/v1/users/profile
**Description**: Updates the authenticated user's profile information.
**Authentication**: Required
**Request**:
```json
{
  "name": "Jane D. Smith",
  "phone": "+2347098765432",
  "profilePicture": "https://example.com/new_jane.jpg"
}
```
**Response**:
```json
{
  "success": true,
  "message": "Profile updated successfully.",
  "data": {
    "user": {
      "_id": "60d0fe4f34651a001c3d1b2a",
      "name": "Jane D. Smith",
      "email": "jane.doe@example.com",
      "phone": "+2347098765432",
      "profilePicture": "https://example.com/new_jane.jpg",
      "updatedAt": "2023-01-01T13:00:00.000Z"
    }
  }
}
```
**Errors**:
- 401: Authentication required / Invalid token.
- 404: User not found.
- 422: Validation failed (e.g., invalid phone format).

#### PUT /api/v1/users/payout-details
**Description**: Registers or updates a seller's bank account details for payouts. This also creates a Paystack transfer recipient.
**Authentication**: Required
**Request**:
```json
{
  "bankName": "044",  // Paystack bank code for Access Bank
  "accountNumber": "0123456789",
  "accountName": "Jane Doe Smith"
}
```
**Response**:
```json
{
  "success": true,
  "message": "Payout details updated successfully.",
  "data": {
    "user": {
      "_id": "60d0fe4f34651a001c3d1b2a",
      "email": "jane.doe@example.com",
      "payoutDetails": {
        "bankName": "Access Bank",
        "accountNumber": "0123456789",
        "accountName": "Jane Doe Smith",
        "paystackRecipientCode": "RCP_abcdefg12345"
      },
      "updatedAt": "2023-01-01T14:00:00.000Z"
    }
  }
}
```
**Errors**:
- 401: Authentication required / Invalid token.
- 404: User not found.
- 422: Validation failed (e.g., account number not 10 digits).
- 502: Payment gateway error (e.g., failed to create transfer recipient).

#### GET /api/v1/users/:id
**Description**: Retrieves the public profile of a specific seller.
**Authentication**: Required (can be made `optionalAuth` if truly public)
**Request**: (No body)
**Response**:
```json
{
  "success": true,
  "message": "Success",
  "data": {
    "user": {
      "_id": "60d0fe4f34651a001c3d1b2a",
      "name": "John Seller",
      "profilePicture": "https://example.com/john.jpg",
      "rating": 4.8,
      "sellerStats": {
        "totalSales": 10,
        "totalRevenue": 250000,
        "completedOrders": 10,
        "disputedOrders": 0,
        "averageRating": 4.8,
        "totalReviews": 5
      },
      "joined": "2022-05-10T08:00:00.000Z"
    }
  }
}
```
**Errors**:
- 401: Authentication required / Invalid token.
- 404: Seller not found.

### Products

#### POST /api/v1/products
**Description**: Creates a new product listing. The product will be associated with the seller's university.
**Authentication**: Required
**Request**:
```json
{
  "title": "Textbook: Introduction to Algorithms",
  "description": "Used textbook for CSC301. Good condition, slight highlighting on a few pages.",
  "price": 15000,
  "category": "Books",
  "images": [
    "https://example.com/product_image1.jpg",
    "https://example.com/product_image2.jpg"
  ],
  "location": "Main Campus Hostel",
  "condition": "USED"
}
```
**Response**:
```json
{
  "success": true,
  "message": "Product listed successfully.",
  "data": {
    "product": {
      "_id": "60d0fe4f34651a001c3d1b2d",
      "title": "Textbook: Introduction to Algorithms",
      "description": "Used textbook for CSC301. Good condition, slight highlighting on a few pages.",
      "price": 15000,
      "category": "Books",
      "images": ["https://example.com/product_image1.jpg"],
      "sellerId": "60d0fe4f34651a001c3d1b2a",
      "universityId": "60d0fe4f34651a001c3d1b2c",
      "location": "Main Campus Hostel",
      "condition": "USED",
      "status": "ACTIVE",
      "viewCount": 0,
      "createdAt": "2023-01-01T15:00:00.000Z",
      "updatedAt": "2023-01-01T15:00:00.000Z"
    }
  }
}
```
**Errors**:
- 401: Authentication required.
- 422: Validation failed (e.g., missing title, invalid price).

#### GET /api/v1/products
**Description**: Lists active products with optional filters, search, and pagination. Authenticated users will automatically see products from their university; unauthenticated users can filter by `universityId` query param or see all active listings.
**Authentication**: Optional
**Request**: (No body)
**Query Parameters**:
- `page` (number, default: 1)
- `limit` (number, default: 20, max: 100)
- `category` (string)
- `condition` (enum: `NEW`, `FAIRLY_USED`, `USED`)
- `minPrice` (number)
- `maxPrice` (number)
- `search` (string)
- `sortBy` (enum: `price`, `createdAt`, `viewCount`, default: `createdAt`)
- `sortOrder` (enum: `asc`, `desc`, default: `desc`)
- `universityId` (string, ObjectId - for unauthenticated users to filter by school)
**Example Query**: `GET /api/v1/products?category=Books&minPrice=10000&search=algorithms&sortBy=price&sortOrder=asc&page=1&limit=10`
**Response**:
```json
{
  "success": true,
  "message": "Products fetched successfully.",
  "data": [
    {
      "_id": "60d0fe4f34651a001c3d1b2d",
      "title": "Textbook: Introduction to Algorithms",
      "price": 15000,
      "category": "Books",
      "images": ["https://example.com/product_image1.jpg"],
      "sellerId": {
        "_id": "60d0fe4f34651a001c3d1b2a",
        "name": "Jane Doe",
        "profilePicture": "https://example.com/jane.jpg",
        "rating": 4.5
      },
      "condition": "USED",
      "status": "ACTIVE"
    }
  ],
  "pagination": {
    "total": 1,
    "page": 1,
    "limit": 10,
    "totalPages": 1,
    "hasNextPage": false,
    "hasPrevPage": false
  }
}
```

#### GET /api/v1/products/user/:id
**Description**: Retrieves all active products listed by a specific seller.
**Authentication**: Optional
**Request**: (No body)
**Query Parameters**: (Same as `GET /products`)
**Response**:
```json
{
  "success": true,
  "message": "Success",
  "data": [
    {
      "_id": "60d0fe4f34651a001c3d1b2d",
      "title": "Textbook: Introduction to Algorithms",
      "price": 15000,
      "images": ["https://example.com/product_image1.jpg"],
      "status": "ACTIVE"
    }
  ],
  "pagination": {
    "total": 1,
    "page": 1,
    "limit": 20,
    "totalPages": 1,
    "hasNextPage": false,
    "hasPrevPage": false
  }
}
```
**Errors**:
- 404: User not found (if seller ID is invalid).

#### GET /api/v1/products/:id
**Description**: Retrieves a single product by its ID. Increments the product's view count.
**Authentication**: Optional
**Request**: (No body)
**Response**:
```json
{
  "success": true,
  "message": "Success",
  "data": {
    "product": {
      "_id": "60d0fe4f34651a001c3d1b2d",
      "title": "Textbook: Introduction to Algorithms",
      "description": "Used textbook for CSC301. Good condition, slight highlighting on a few pages.",
      "price": 15000,
      "category": "Books",
      "images": ["https://example.com/product_image1.jpg"],
      "sellerId": {
        "_id": "60d0fe4f34651a001c3d1b2a",
        "name": "Jane Doe",
        "profilePicture": "https://example.com/jane.jpg",
        "rating": 4.5,
        "sellerStats": {
          "totalSales": 5, "totalRevenue": 150000, "completedOrders": 5, "disputedOrders": 0, "averageRating": 4.5, "totalReviews": 2
        }
      },
      "universityId": "60d0fe4f34651a001c3d1b2c",
      "location": "Main Campus Hostel",
      "condition": "USED",
      "status": "ACTIVE",
      "viewCount": 1,
      "createdAt": "2023-01-01T15:00:00.000Z",
      "updatedAt": "2023-01-01T15:00:00.000Z"
    }
  }
}
```
**Errors**:
- 404: Product not found.

#### PUT /api/v1/products/:id
**Description**: Updates an existing product listing. Only the seller who created the product can update it. Sold products cannot be updated.
**Authentication**: Required
**Request**:
```json
{
  "price": 14000,
  "description": "Updated description: Used textbook, excellent condition now!"
}
```
**Response**:
```json
{
  "success": true,
  "message": "Product updated successfully.",
  "data": {
    "product": {
      "_id": "60d0fe4f34651a001c3d1b2d",
      "price": 14000,
      "description": "Updated description: Used textbook, excellent condition now!",
      "updatedAt": "2023-01-01T16:00:00.000Z"
    }
  }
}
```
**Errors**:
- 401: Authentication required / Invalid token.
- 403: Not authorized (if not seller).
- 404: Product not found.
- 400: Sold products cannot be edited.
- 422: Validation failed.

#### DELETE /api/v1/products/:id
**Description**: Deletes (soft-deletes by setting status to `REMOVED`) a product listing. Only the seller can remove their product. Sold products cannot be removed.
**Authentication**: Required
**Request**: (No body)
**Response**:
```json
{
  "success": true,
  "message": "Product removed successfully.",
  "data": null
}
```
**Errors**:
- 401: Authentication required / Invalid token.
- 403: Not authorized (if not seller).
- 404: Product not found.
- 400: Sold products cannot be removed.

### Orders

#### POST /api/v1/orders/create
**Description**: Creates a new order for a product. The order initially has a `PENDING_PAYMENT` status and provides virtual account details for payment.
**Authentication**: Required
**Request**:
```json
{
  "productId": "60d0fe4f34651a001c3d1b2d"
}
```
**Response**:
```json
{
  "success": true,
  "message": "Order created. Transfer the specified amount to the virtual account within 30 minutes.",
  "data": {
    "order": {
      "_id": "60d0fe4f34651a001c3d1b2e",
      "productId": "60d0fe4f34651a001c3d1b2d",
      "buyerId": "60d0fe4f34651a001c3d1b2a",
      "sellerId": "60d0fe4f34651a001c3d1b2f",
      "amount": 15000,
      "platformFee": 750,
      "status": "PENDING_PAYMENT",
      "paymentReference": "TRX-123456789",
      "virtualAccountNumber": "0123456789",
      "virtualAccountBank": "Wema Bank",
      "virtualAccountExpiresAt": "2023-01-01T17:30:00.000Z",
      "createdAt": "2023-01-01T17:00:00.000Z"
    },
    "virtualAccountNumber": "0123456789",
    "bankName": "Wema Bank",
    "expiresAt": "2023-01-01T17:30:00.000Z"
  }
}
```
**Errors**:
- 401: Authentication required.
- 404: Product not found.
- 400: Product not available / Cannot purchase your own product.
- 403: You can only purchase products listed within your university.

#### GET /api/v1/orders/user
**Description**: Retrieves all orders (as buyer or seller) for the authenticated user.
**Authentication**: Required
**Request**: (No body)
**Query Parameters**:
- `page` (number, default: 1)
- `limit` (number, default: 20, max: 100)
- `status` (enum: `PENDING_PAYMENT`, `FUNDS_HELD`, `SHIPPED`, `DELIVERED`, `COMPLETED`, `DISPUTED`, `REFUNDED`, `CANCELLED`)
**Response**:
```json
{
  "success": true,
  "message": "Orders fetched successfully.",
  "data": [
    {
      "_id": "60d0fe4f34651a001c3d1b2e",
      "productId": {
        "_id": "60d0fe4f34651a001c3d1b2d",
        "title": "Textbook: Introduction to Algorithms",
        "images": ["https://example.com/product_image1.jpg"],
        "price": 15000
      },
      "buyerId": {
        "_id": "60d0fe4f34651a001c3d1b2a",
        "name": "Jane Doe",
        "profilePicture": "https://example.com/jane.jpg"
      },
      "sellerId": {
        "_id": "60d0fe4f34651a001c3d1b2f",
        "name": "John Seller",
        "profilePicture": "https://example.com/john.jpg"
      },
      "amount": 15000,
      "status": "SHIPPED",
      "createdAt": "2023-01-01T17:00:00.000Z"
    }
  ],
  "pagination": {
    "total": 1,
    "page": 1,
    "limit": 20,
    "totalPages": 1,
    "hasNextPage": false,
    "hasPrevPage": false
  }
}
```
**Errors**:
- 401: Authentication required / Invalid token.

#### GET /api/v1/orders/:id
**Description**: Retrieves a single order by its ID. Only the buyer, seller, or an admin can view the order.
**Authentication**: Required
**Request**: (No body)
**Response**:
```json
{
  "success": true,
  "message": "Success",
  "data": {
    "order": {
      "_id": "60d0fe4f34651a001c3d1b2e",
      "productId": {
        "_id": "60d0fe4f34651a001c3d1b2d",
        "title": "Textbook: Introduction to Algorithms",
        "images": ["https://example.com/product_image1.jpg"],
        "price": 15000
      },
      "buyerId": {
        "_id": "60d0fe4f34651a001c3d1b2a",
        "name": "Jane Doe",
        "email": "jane.doe@example.com",
        "profilePicture": "https://example.com/jane.jpg"
      },
      "sellerId": {
        "_id": "60d0fe4f34651a001c3d1b2f",
        "name": "John Seller",
        "email": "john.seller@example.com",
        "profilePicture": "https://example.com/john.jpg"
      },
      "amount": 15000,
      "status": "SHIPPED",
      "shippingInfo": {
        "carrier": "DHL",
        "trackingNumber": "DHL123456789",
        "shippedAt": "2023-01-02T10:00:00.000Z"
      },
      "createdAt": "2023-01-01T17:00:00.000Z",
      "updatedAt": "2023-01-02T10:00:00.000Z"
    }
  }
}
```
**Errors**:
- 401: Authentication required / Invalid token.
- 403: You do not have access to this order.
- 404: Order not found.

#### POST /api/v1/orders/:id/ship
**Description**: Seller marks an order as shipped, optionally providing tracking details. Only orders with `FUNDS_HELD` status can be shipped.
**Authentication**: Required
**Request**:
```json
{
  "carrier": "DHL",
  "trackingNumber": "DHL123456789"
}
```
**Response**:
```json
{
  "success": true,
  "message": "Order marked as shipped.",
  "data": {
    "order": {
      "_id": "60d0fe4f34651a001c3d1b2e",
      "status": "SHIPPED",
      "shippingInfo": {
        "carrier": "DHL",
        "trackingNumber": "DHL123456789",
        "shippedAt": "2023-01-02T10:00:00.000Z"
      },
      "updatedAt": "2023-01-02T10:00:00.000Z"
    }
  }
}
```
**Errors**:
- 401: Authentication required / Invalid token.
- 403: Not authorized (if not seller).
- 404: Order not found.
- 400: Cannot mark as shipped, payment must be confirmed first.

#### POST /api/v1/orders/:id/confirm-delivery
**Description**: Buyer confirms the delivery of an order. This action triggers the release of funds from escrow to the seller. Only orders with `SHIPPED` status can be confirmed.
**Authentication**: Required
**Request**: (No body)
**Response**:
```json
{
  "success": true,
  "message": "Delivery confirmed. Payment has been released to the seller.",
  "data": {
    "order": {
      "_id": "60d0fe4f34651a001c3d1b2e",
      "status": "COMPLETED",
      "deliveryConfirmedAt": "2023-01-03T11:00:00.000Z",
      "escrowReleasedAt": "2023-01-03T11:00:00.000Z",
      "updatedAt": "2023-01-03T11:00:00.000Z"
    }
  }
}
```
**Errors**:
- 401: Authentication required / Invalid token.
- 403: Only the buyer can confirm delivery.
- 404: Order not found.
- 400: Cannot confirm delivery, order must be in SHIPPED state.

#### POST /api/v1/orders/:id/dispute
**Description**: Buyer opens a dispute for an order. Only orders with `FUNDS_HELD` or `SHIPPED` status can be disputed.
**Authentication**: Required
**Request**:
```json
{
  "reason": "Item received is not as described in the product listing."
}
```
**Response**:
```json
{
  "success": true,
  "message": "Dispute opened. Our team will review your case.",
  "data": {
    "order": {
      "_id": "60d0fe4f34651a001c3d1b2e",
      "status": "DISPUTED",
      "disputeReason": "Item received is not as described in the product listing.",
      "updatedAt": "2023-01-04T12:00:00.000Z"
    }
  }
}
```
**Errors**:
- 401: Authentication required / Invalid token.
- 403: Not authorized (if not buyer).
- 400: Order cannot be disputed in its current state.
- 422: Validation failed (e.g., missing reason).

### Reviews

#### POST /api/v1/reviews
**Description**: Buyer leaves a review for a seller after a completed order. Each buyer can review a seller only once.
**Authentication**: Required
**Request**:
```json
{
  "sellerId": "60d0fe4f34651a001c3d1b2f",
  "orderId": "60d0fe4f34651a001c3d1b2e",
  "rating": 5,
  "comment": "Fast shipping and product exactly as described. Great seller!"
}
```
**Response**:
```json
{
  "success": true,
  "message": "Review submitted successfully.",
  "data": {
    "review": {
      "_id": "60d0fe4f34651a001c3d1b30",
      "reviewerId": "60d0fe4f34651a001c3d1b2a",
      "sellerId": "60d0fe4f34651a001c3d1b2f",
      "orderId": "60d0fe4f34651a001c3d1b2e",
      "rating": 5,
      "comment": "Fast shipping and product exactly as described. Great seller!",
      "createdAt": "2023-01-05T13:00:00.000Z"
    }
  }
}
```
**Errors**:
- 401: Authentication required.
- 403: You can only review sellers after a completed transaction.
- 409: You have already reviewed this seller.
- 422: Validation failed (e.g., invalid rating).

#### GET /api/v1/reviews/seller/:id
**Description**: Retrieves all reviews for a specific seller.
**Authentication**: Not Required
**Request**: (No body)
**Query Parameters**:
- `page` (number, default: 1)
- `limit` (number, default: 20, max: 100)
**Response**:
```json
{
  "success": true,
  "message": "Reviews fetched.",
  "data": [
    {
      "_id": "60d0fe4f34651a001c3d1b30",
      "reviewerId": {
        "_id": "60d0fe4f34651a001c3d1b2a",
        "name": "Jane Doe",
        "profilePicture": "https://example.com/jane.jpg"
      },
      "sellerId": "60d0fe4f34651a001c3d1b2f",
      "orderId": "60d0fe4f34651a001c3d1b2e",
      "rating": 5,
      "comment": "Fast shipping and product exactly as described. Great seller!",
      "createdAt": "2023-01-05T13:00:00.000Z"
    }
  ],
  "pagination": {
    "total": 1,
    "page": 1,
    "limit": 20,
    "totalPages": 1,
    "hasNextPage": false,
    "hasPrevPage": false
  }
}
```

### Universities

#### GET /api/v1/universities
**Description**: Retrieves a list of all active universities. This is used for the registration dropdown.
**Authentication**: Not Required
**Request**: (No body)
**Response**:
```json
{
  "success": true,
  "message": "Universities fetched successfully.",
  "data": {
    "universities": [
      {
        "_id": "60d0fe4f34651a001c3d1b2c",
        "name": "Federal University of Technology, Akure",
        "shortName": "FUTA",
        "location": "Akure, Ondo State"
      },
      {
        "_id": "60d0fe4f34651a001c3d1b2b",
        "name": "University of Lagos",
        "shortName": "UNILAG",
        "location": "Akoka, Lagos State"
      }
    ]
  }
}
```

### Webhooks

#### POST /api/v1/webhooks/payments
**Description**: Handles incoming payment webhooks from ALATPay. This endpoint is crucial for confirming payments and moving orders into escrow. It expects the raw request body for signature verification.
**Authentication**: Verified via `x-alatpay-signature` header (HMAC-SHA256).
**Request**: (ALATPay webhook payload, raw JSON body)
```json
{
  "event": "charge.success",
  "data": {
    "id": "TRX-123456789",
    "status": "success",
    "amount": 1500000,
    "currency": "NGN",
    "reference": "your_order_ref",
    "metadata": {
      "order_id": "60d0fe4f34651a001c3d1b2e"
    }
  }
}
```
**Response**:
```json
{
  "success": true
}
```
**Errors**:
- 400: Invalid webhook request (missing signature/raw body).
- 401: Invalid signature (possible tampering).

### Admin Routes

All admin routes are prefixed with `/api/v1/admin` and require authentication with an `admin` role.

#### GET /api/v1/admin/stats
**Description**: Retrieves dashboard statistics for administrators, including total users, products, orders, and escrow sums.
**Authentication**: Required (Admin role)
**Request**: (No body)
**Response**:
```json
{
  "success": true,
  "message": "Success",
  "data": {
    "stats": {
      "totalUsers": 100,
      "totalProducts": 50,
      "totalOrders": 200,
      "disputedOrders": 5,
      "completedOrders": 180,
      "totalEscrowHeld": 1500000,
      "totalEscrowReleased": 12000000
    }
  }
}
```
**Errors**:
- 401: Authentication required / Invalid token.
- 403: You do not have permission to perform this action.

#### GET /api/v1/admin/orders
**Description**: Retrieves all orders on the platform with optional filtering by status, buyer, or seller.
**Authentication**: Required (Admin role)
**Request**: (No body)
**Query Parameters**:
- `page` (number, default: 1)
- `limit` (number, default: 20, max: 100)
- `status` (enum: `PENDING_PAYMENT`, `FUNDS_HELD`, `SHIPPED`, `DELIVERED`, `COMPLETED`, `DISPUTED`, `REFUNDED`, `CANCELLED`)
- `buyerId` (string, ObjectId)
- `sellerId` (string, ObjectId)
**Response**:
```json
{
  "success": true,
  "message": "Orders fetched.",
  "data": [
    {
      "_id": "60d0fe4f34651a001c3d1b2e",
      "productId": {
        "_id": "60d0fe4f34651a001c3d1b2d",
        "title": "Textbook: Introduction to Algorithms",
        "price": 15000
      },
      "buyerId": {
        "_id": "60d0fe4f34651a001c3d1b2a",
        "name": "Jane Doe",
        "email": "jane.doe@example.com"
      },
      "sellerId": {
        "_id": "60d0fe4f34651a001c3d1b2f",
        "name": "John Seller",
        "email": "john.seller@example.com"
      },
      "status": "DISPUTED",
      "amount": 15000
    }
  ],
  "pagination": {
    "total": 1,
    "page": 1,
    "limit": 20,
    "totalPages": 1,
    "hasNextPage": false,
    "hasPrevPage": false
  }
}
```
**Errors**:
- 401: Authentication required / Invalid token.
- 403: You do not have permission to perform this action.

#### GET /api/v1/admin/disputes
**Description**: Retrieves all orders currently in a `DISPUTED` status.
**Authentication**: Required (Admin role)
**Request**: (No body)
**Query Parameters**: (Same as `GET /admin/orders`)
**Response**:
```json
{
  "success": true,
  "message": "Disputes fetched.",
  "data": [
    {
      "_id": "60d0fe4f34651a001c3d1b2e",
      "productId": {
        "_id": "60d0fe4f34651a001c3d1b2d",
        "title": "Textbook: Introduction to Algorithms",
        "price": 15000,
        "images": ["https://example.com/product_image1.jpg"]
      },
      "buyerId": {
        "_id": "60d0fe4f34651a001c3d1b2a",
        "name": "Jane Doe",
        "email": "jane.doe@example.com",
        "phone": "+2348012345678"
      },
      "sellerId": {
        "_id": "60d0fe4f34651a001c3d1b2f",
        "name": "John Seller",
        "email": "john.seller@example.com",
        "phone": "+2347012345678"
      },
      "status": "DISPUTED",
      "disputeReason": "Item received is not as described.",
      "createdAt": "2023-01-04T12:00:00.000Z"
    }
  ],
  "pagination": {
    "total": 1,
    "page": 1,
    "limit": 20,
    "totalPages": 1,
    "hasNextPage": false,
    "hasPrevPage": false
  }
}
```
**Errors**:
- 401: Authentication required / Invalid token.
- 403: You do not have permission to perform this action.

#### POST /api/v1/admin/resolve-dispute
**Description**: Resolves a disputed order by either refunding the buyer or releasing funds to the seller.
**Authentication**: Required (Admin role)
**Request**:
```json
{
  "orderId": "60d0fe4f34651a001c3d1b2e",
  "resolution": "REFUND_BUYER",
  "notes": "Buyer provided sufficient proof of item not matching description."
}
```
**Response**:
```json
{
  "success": true,
  "message": "Dispute resolved successfully.",
  "data": {
    "order": {
      "_id": "60d0fe4f34651a001c3d1b2e",
      "status": "REFUNDED",
      "disputeResolvedAt": "2023-01-05T14:00:00.000Z",
      "disputeResolvedBy": "60d0fe4f34651a001c3d1b2g"
    }
  }
}
```
**Errors**:
- 401: Authentication required / Invalid token.
- 403: You do not have permission to perform this action.
- 404: Disputed order not found.
- 400: Invalid resolution type / Cannot refund order in its current state.

#### POST /api/v1/admin/users/:id/ban
**Description**: Bans a user account, preventing them from logging in or using the platform.
**Authentication**: Required (Admin role)
**Request**: (No body)
**Response**:
```json
{
  "success": true,
  "message": "User banned successfully.",
  "data": {
    "user": {
      "_id": "60d0fe4f34651a001c3d1b2a",
      "email": "jane.doe@example.com",
      "isBanned": true,
      "updatedAt": "2023-01-05T15:00:00.000Z"
    }
  }
}
```
**Errors**:
- 401: Authentication required / Invalid token.
- 403: You do not have permission to perform this action.
- 404: User not found.

#### POST /api/v1/admin/users/:id/unban
**Description**: Unbans a user account, allowing them to access the platform again.
**Authentication**: Required (Admin role)
**Request**: (No body)
**Response**:
```json
{
  "success": true,
  "message": "User unbanned successfully.",
  "data": {
    "user": {
      "_id": "60d0fe4f34651a001c3d1b2a",
      "email": "jane.doe@example.com",
      "isBanned": false,
      "updatedAt": "2023-01-05T16:00:00.000Z"
    }
  }
}
```
**Errors**:
- 401: Authentication required / Invalid token.
- 403: You do not have permission to perform this action.
- 404: User not found.

#### GET /api/v1/admin/universities
**Description**: Retrieves a list of all universities, including disabled ones.
**Authentication**: Required (Admin role)
**Request**: (No body)
**Response**:
```json
{
  "success": true,
  "message": "All universities fetched.",
  "data": {
    "universities": [
      {
        "_id": "60d0fe4f34651a001c3d1b2c",
        "name": "Federal University of Technology, Akure",
        "shortName": "FUTA",
        "location": "Akure, Ondo State",
        "isActive": true,
        "createdBy": {
          "_id": "60d0fe4f34651a001c3d1b2g",
          "name": "Admin User",
          "email": "admin@example.com"
        },
        "createdAt": "2023-01-01T08:00:00.000Z"
      }
    ]
  }
}
```
**Errors**:
- 401: Authentication required / Invalid token.
- 403: You do not have permission to perform this action.

#### POST /api/v1/admin/universities
**Description**: Creates a new university record.
**Authentication**: Required (Admin role)
**Request**:
```json
{
  "name": "New State University",
  "shortName": "NSU",
  "location": "Lagos"
}
```
**Response**:
```json
{
  "success": true,
  "message": "University created successfully.",
  "data": {
    "university": {
      "_id": "60d0fe4f34651a001c3d1b31",
      "name": "New State University",
      "shortName": "NSU",
      "location": "Lagos",
      "isActive": true,
      "createdBy": "60d0fe4f34651a001c3d1b2g",
      "createdAt": "2023-01-05T17:00:00.000Z"
    }
  }
}
```
**Errors**:
- 401: Authentication required / Invalid token.
- 403: You do not have permission to perform this action.
- 409: A university with this name already exists.
- 422: Validation failed (e.g., missing name).

#### PATCH /api/v1/admin/universities/:id
**Description**: Updates an existing university's details (name, short name, location, or active status).
**Authentication**: Required (Admin role)
**Request**:
```json
{
  "name": "Updated State University",
  "isActive": false
}
```
**Response**:
```json
{
  "success": true,
  "message": "University updated successfully.",
  "data": {
    "university": {
      "_id": "60d0fe4f34651a001c3d1b31",
      "name": "Updated State University",
      "shortName": "NSU",
      "location": "Lagos",
      "isActive": false,
      "updatedAt": "2023-01-05T18:00:00.000Z"
    }
  }
}
```
**Errors**:
- 401: Authentication required / Invalid token.
- 403: You do not have permission to perform this action.
- 404: University not found.
- 409: Another university with this name already exists.
- 422: Validation failed.

## Contributing

We welcome contributions! If you're looking to contribute, please keep the following guidelines in mind:

1.  **Fork the Repository**: Start by forking the project repository.
2.  **Create a Feature Branch**: Create a new branch for your feature or bug fix: `git checkout -b feature/your-feature-name`.
3.  **Code and Test**: Implement your changes and ensure all tests pass. If adding new features, please write appropriate tests.
4.  **Lint and Format**: Ensure your code adheres to the project's coding style.
5.  **Commit**: Write clear, concise commit messages.
6.  **Pull Request**: Submit a pull request to the `main` branch with a detailed description of your changes.

## License

This project is licensed under the ISC License.

## Author Info

Connect with me!

*   **LinkedIn**: [Your LinkedIn](https://linkedin.com/in/yourusername)
*   **X (Twitter)**: [@yourhandle](https://x.com/yourhandle)

---

[![Readme was generated by Dokugen](https://img.shields.io/badge/Readme%20was%20generated%20by-Dokugen-brightgreen)](https://www.npmjs.com/package/dokugen)