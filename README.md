# Assessly — Online Exam Management & Assessment Platform

[![CI Pipeline](https://github.com/bonssss/assessly/actions/workflows/ci.yml/badge.svg)](https://github.com/bonssss/assessly/actions/workflows/ci.yml)
[![License: ISC](https://img.shields.io/badge/License-ISC-blue.svg)](https://opensource.org/licenses/ISC)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7+-blue.svg)](https://www.typescriptlang.org/)
[![Database: Supabase](https://img.shields.io/badge/Database-Supabase%20PostgreSQL-3ECF8E.svg)](https://supabase.com/)

**Assessly** is an online examination, question bank management, and self-assessment platform built according to the **Software Requirements Specification (SRS v1.0)**. It supports automated single-choice MCQ scoring, server-side timed exam enforcement, free trial quotas, manual offline payment verification (Telebirr & CBE), learning resource paywalls, and comprehensive administrative audit logging.

---

## 📁 Repository Structure

```
assessly/
├── .github/
│   └── workflows/
│       └── ci.yml               # GitHub Actions CI/CD pipeline
├── docker-compose.yml           # Production Docker multi-container orchestration
├── backend/                     # Express 5 + TypeScript + Prisma Backend API
│   ├── Dockerfile               # Production multi-stage Alpine container
│   ├── prisma/
│   │   ├── schema.prisma        # Complete relational schema (16 models/enums)
│   │   └── seed.ts              # Seeding departments, payment methods, packages, admin, exit exam question bank
│   ├── scripts/
│   │   └── create-admin.ts      # CLI script for creating custom Admin accounts
│   ├── src/
│   │   ├── app.ts               # Express application with Helmet & CORS
│   │   ├── server.ts            # HTTP server entrypoint
│   │   ├── common/              # Middlewares, storage adapters, utils, errors
│   │   └── modules/             # Auth, Depts, Questions, Exams, Payments, Resources, Admin
│   ├── tests/
│   │   └── unit/                # 28 test suites (105/105 tests passing)
│   └── uploads/                 # Local disk storage for receipts and study materials
├── frontend/                    # TanStack Start / React 19 Client UI
│   ├── Dockerfile               # Production multi-stage Alpine container
│   └── src/                     # Student exam portal, admin dashboard & payment routes
├── docs/                        # Comprehensive documentation
│   ├── TECHNICAL_DOCUMENTATION.md # Architecture, database schema, security & data flows
│   └── API_TESTING_GUIDE.md       # End-to-end lifecycle testing & cURL/Postman guide
└── postman/                     # Postman Collection & Environment
    ├── Assessly_API.postman_collection.json # Complete API collection (9 folders)
    ├── Assessly_Local.postman_environment.json # Local environment config
    └── README.md                # Postman quick-start guide
```

---

## 🐳 Docker Deployment (Full Stack)

Assessly includes production-ready container configurations for both backend and frontend orchestrated with Docker Compose:

```bash
# 1. Provide your environment variables in backend/.env
# (DATABASE_URL, JWT_SECRET, EMAIL_USER, EMAIL_PASS)

# 2. Build and launch all services in detached mode
docker compose up --build -d

# 3. View live container logs
docker compose logs -f

# 4. Tear down containers and volumes
docker compose down
```

The services will be available at:
- **Frontend Web UI**: `http://localhost:8080`
- **Backend API**: `http://localhost:3000/api/v1`
- **API Health Check**: `http://localhost:3000/api/v1/health`

To use a backend at another address, build the frontend with it: `VITE_API_URL=https://api.example.com/api/v1 docker compose up --build -d`.

---

## ⚡ Quick Start (Local Backend)

### 1. Prerequisites
- **Node.js**: v20 or higher (v24 recommended)
- **Supabase Cloud Account** or local PostgreSQL instance

### 2. Environment Configuration
Navigate to `backend/` and copy `.env.example` to `.env`:
```bash
cd backend
cp .env.example .env
```
Ensure your `DATABASE_URL` is configured for your Supabase pooler:
```env
PORT=3000
NODE_ENV=development
CORS_ORIGIN=*
JWT_SECRET=<output of: openssl rand -base64 32>
SEED_ADMIN_PASSWORD=<your private admin password, min 12 characters>
DATABASE_URL="postgresql://postgres.[PROJECT-REF]:[PASSWORD]@aws-0-[REGION].pooler.supabase.com:5432/postgres?sslmode=require&connect_timeout=30&pool_timeout=30"
FREE_TRIAL_QUOTA=5
STORAGE_DRIVER=local
```

### 3. Database Migration & Seeding
Push the Prisma schema to Supabase and seed initial departments and packages:
```bash
npx prisma db push
npm run db:seed
```

### 4. Start Development Server
```bash
npm run dev
```
The API is now running at `http://localhost:3000/api/v1`!

---

## 🛡️ Super Admin Account

There is no default password. `npm run db:seed` creates the first `SUPER_ADMIN` from `SEED_ADMIN_EMAIL` (default `admin@assessly.com`) and `SEED_ADMIN_PASSWORD`, and skips this step if no valid password is set.

To create additional administrators via CLI:
```bash
npm run admin:create custom.admin@assessly.com "<private password>" "Custom Admin" ADMIN
```

---

## 🧪 Testing & Verification

Run the automated test suite (28 suites, 105 tests):
```bash
npm test
```
All 105 tests pass with 0 failures, covering:
- Admin schema validation, self-protection guards, and department analytics computation
- Password hashing, password reset tokens, and JWT authentication lifecycle
- Timed exam deadline computation, graceful grace period, and duplicate submission locks
- Dynamic payment verification, state transition rules, and package entitlements
- Question bank sanitization (stripping answer keys for students) and trial quota enforcement
- Study resource access rules by entitlement scope (universal vs department-level)

Verify TypeScript compilation:
```bash
npm run build
```

---

## 📖 In-Depth Documentation

- 📘 **[Technical Documentation](docs/TECHNICAL_DOCUMENTATION.md)**: Layered architecture, data flows, security controls, and entity relationships.
- 🧪 **[End-to-End API Testing Guide](docs/API_TESTING_GUIDE.md)**: Complete 10-step lifecycle testing flow from admin creation to exam submission.
- 📮 **[Postman Collection Guide](postman/README.md)**: Importing the collection and utilizing environment variables.
