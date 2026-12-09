import Database from "better-sqlite3";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Config } from "./config.js";
import { DATABASES, type DatabaseName } from "./database.js";
import { DEMO_DOCUMENTS, renderDocument } from "./demo-documents.js";

export interface SeededDatabase {
  name: DatabaseName;
  path: string;
  rows: number;
}

export interface SeededDocument {
  slug: string;
  path: string;
}

export interface SeedResult {
  dbDir: string;
  contentDir: string;
  databases: SeededDatabase[];
  documents: SeededDocument[];
}

interface Customer {
  id: number;
  name: string;
  email: string;
  country: string;
  segment: "consumer" | "small_business" | "enterprise";
  createdAt: string;
}

interface Product {
  id: number;
  sku: string;
  name: string;
  category: string;
  priceCents: number;
  active: number;
}

interface Order {
  id: number;
  customerId: number;
  orderDate: string;
  status: "paid" | "pending" | "refunded" | "cancelled";
  channel: "web" | "mobile" | "partner";
  totalCents: number;
}

interface OrderItem {
  id: number;
  orderId: number;
  productId: number;
  quantity: number;
  unitPriceCents: number;
}

interface Agent {
  id: number;
  name: string;
  team: "onboarding" | "billing" | "platform" | "success";
  region: "EMEA" | "AMER" | "APAC";
}

interface Ticket {
  id: number;
  subject: string;
  status: "open" | "pending" | "resolved" | "reopened";
  priority: "low" | "normal" | "high" | "urgent";
  category: string;
  agentId: number;
  openedAt: string;
  closedAt: string | null;
  satisfaction: number | null;
}

interface TicketMessage {
  id: number;
  ticketId: number;
  sender: "customer" | "agent";
  body: string;
  createdAt: string;
}

interface Role {
  id: number;
  title: string;
  department: string;
  location: string;
  status: "open" | "closed" | "paused";
  openedAt: string;
}

interface Candidate {
  id: number;
  name: string;
  email: string;
  source: "linkedin" | "referral" | "job_board" | "community";
  yearsExperience: number;
  appliedAt: string;
}

interface Application {
  id: number;
  roleId: number;
  candidateId: number;
  stage: "applied" | "screen" | "interview" | "offer" | "rejected" | "hired";
  score: number;
  updatedAt: string;
}

interface Interview {
  id: number;
  applicationId: number;
  interviewer: string;
  scheduledAt: string;
  outcome: "pending" | "pass" | "fail" | "no_show";
}

const CUSTOMER_NAMES = [
  "Mira Kovalenko",
  "Jonas Berg",
  "Priya Raman",
  "Elena Rossi",
  "Tomas Novak",
  "Aiko Tanaka",
  "Sam Okafor",
  "Lea Muller",
  "Noor Haddad",
  "Diego Alvarez",
  "Hannah Cole",
  "Ravi Mehta",
  "Sofia Lindqvist",
  "Mateo Silva",
  "Amara Nwosu",
  "Lukas Weber",
  "Chloe Martin",
  "Ibrahim Farah",
] as const;

const COUNTRIES = ["DE", "FR", "NL", "PL", "ES", "SE", "US", "CA", "BR", "JP", "NG", "AE"] as const;
const SEGMENTS = ["consumer", "small_business", "enterprise"] as const;

const PRODUCTS: ReadonlyArray<{
  name: string;
  category: string;
  priceCents: number;
}> = [
  { name: "Aster Desk Lamp", category: "home", priceCents: 4900 },
  { name: "Ridge Notebook", category: "office", priceCents: 1400 },
  { name: "Halo Headphones", category: "audio", priceCents: 12900 },
  { name: "Fold Travel Mug", category: "travel", priceCents: 2600 },
  { name: "Slate Keyboard", category: "office", priceCents: 8900 },
  { name: "Lumen Monitor Stand", category: "office", priceCents: 7200 },
  { name: "Wool Desk Mat", category: "office", priceCents: 3900 },
  { name: "Drift Speaker", category: "audio", priceCents: 6400 },
  { name: "Copper Kettle", category: "kitchen", priceCents: 5600 },
  { name: "Trail Bottle", category: "travel", priceCents: 2200 },
  { name: "Pebble Mouse", category: "office", priceCents: 4500 },
  { name: "Linen Apron", category: "kitchen", priceCents: 3100 },
  { name: "Nimbus Cushion", category: "home", priceCents: 3500 },
  { name: "Signal Cable Kit", category: "office", priceCents: 1900 },
  { name: "Atlas Backpack", category: "travel", priceCents: 9800 },
  { name: "Frame Wall Clock", category: "home", priceCents: 4200 },
];

const AGENTS: ReadonlyArray<{
  name: string;
  team: Agent["team"];
  region: Agent["region"];
}> = [
  { name: "Nadia Petrenko", team: "billing", region: "EMEA" },
  { name: "Owen Clarke", team: "onboarding", region: "AMER" },
  { name: "Yuki Sato", team: "platform", region: "APAC" },
  { name: "Farah Idris", team: "success", region: "EMEA" },
  { name: "Marco Bianchi", team: "platform", region: "EMEA" },
  { name: "Grace Kim", team: "billing", region: "AMER" },
  { name: "Peter Nowak", team: "onboarding", region: "EMEA" },
  { name: "Ana Duarte", team: "success", region: "AMER" },
];

const TICKET_SUBJECTS = [
  "Cannot export monthly invoice",
  "SSO login loops after password reset",
  "Webhook retries arrive twice",
  "Need help adding a second workspace",
  "Seat count looks wrong after upgrade",
  "Dashboard shows stale usage numbers",
  "API returns 429 during nightly sync",
  "How do I rotate an access token",
  "Billing address cannot be changed",
  "New teammate did not receive invite",
  "Audit log is missing admin actions",
  "Mobile app disconnects on upload",
  "Payment failed but card was charged",
  "Looking for onboarding checklist",
  "Report schedule stopped after rename",
  "Urgent outage in EU region",
  "Suspicious login notification",
  "CSV import skips blank rows",
  "Need data retention documentation",
  "Cannot delete an old project",
] as const;

const CUSTOMER_MESSAGES = [
  "We started seeing this after the last update. It happens for every admin in our workspace.",
  "I followed the help article twice and still get the same result. Screenshot attached in the portal.",
  "This is blocking our month-end close. Could someone confirm whether it is a known issue?",
  "It worked yesterday, so I am not sure what changed. No new browser extensions were added.",
  "Our security team needs a short written explanation before we can enable this for everyone.",
  "The number on the dashboard does not match the export. I can share the CSV if useful.",
] as const;

const AGENT_MESSAGES = [
  "Thanks for the detail. I reproduced this and escalated it to the platform team.",
  "Could you confirm the workspace ID and the approximate time of the last failed attempt?",
  "A fix is rolling out now. Please retry in about ten minutes and tell us if it persists.",
  "I adjusted the seat count and added a note for the next invoice. Sorry for the confusion.",
  "We have documented this flow and will link the updated article once it publishes.",
] as const;

const ROLES: ReadonlyArray<{
  title: string;
  department: string;
  location: string;
  status: Role["status"];
  openedAt: string;
}> = [
  { title: "Senior Backend Engineer", department: "Engineering", location: "Remote (EMEA)", status: "open", openedAt: "2025-09-02" },
  { title: "Product Designer", department: "Design", location: "Berlin", status: "open", openedAt: "2025-09-16" },
  { title: "Data Analyst", department: "Data", location: "Remote (AMER)", status: "open", openedAt: "2025-10-01" },
  { title: "Support Engineer", department: "Support", location: "Lisbon", status: "open", openedAt: "2025-10-14" },
  { title: "Technical Writer", department: "Product", location: "Remote", status: "paused", openedAt: "2025-08-11" },
  { title: "Engineering Manager", department: "Engineering", location: "London", status: "open", openedAt: "2025-11-03" },
  { title: "Solutions Architect", department: "Sales", location: "New York", status: "closed", openedAt: "2025-07-21" },
];

const FIRST_NAMES = [
  "Alina", "Ben", "Camila", "Dmitri", "Esther", "Felix", "Gita", "Hugo",
  "Ines", "Jakub", "Keiko", "Lars", "Maya", "Nils", "Olga", "Pablo",
  "Quinn", "Rosa", "Sven", "Tara", "Umar", "Vera", "Wes", "Xenia",
  "Yusuf", "Zoe",
] as const;

const LAST_NAMES = [
  "Ahmed", "Bauer", "Costa", "Dubois", "Eriksen", "Fischer", "Garcia",
  "Hansen", "Ivanova", "Jensen", "Keller", "Lopez", "Meyer", "Novak",
  "Okafor", "Pereira", "Quist", "Rahman", "Schmidt", "Tanaka", "Ueda",
  "Varga", "Wagner", "Xu", "Yilmaz", "Zimmer",
] as const;

const SOURCES = ["linkedin", "referral", "job_board", "community"] as const;
const INTERVIEWERS = [
  "Nadia Petrenko",
  "Owen Clarke",
  "Yuki Sato",
  "Marco Bianchi",
  "Grace Kim",
] as const;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function pick<T>(rng: () => number, values: readonly T[]): T {
  const value = values[Math.floor(rng() * values.length)];
  if (value === undefined) throw new Error("Cannot pick from an empty list");
  return value;
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, "0");
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.+|\.+$/g, "");
}

function isoDay(dayOffset: number): string {
  const date = new Date(Date.UTC(2025, 0, 1 + dayOffset));
  return date.toISOString().slice(0, 10);
}

function buildCustomers(): Customer[] {
  return CUSTOMER_NAMES.map((name, index) => ({
    id: index + 1,
    name,
    email: `${slugify(name)}@example.com`,
    country: COUNTRIES[index % COUNTRIES.length] ?? "DE",
    segment: SEGMENTS[index % SEGMENTS.length] ?? "consumer",
    createdAt: isoDay(index * 9),
  }));
}

function buildProducts(): Product[] {
  return PRODUCTS.map((product, index) => ({
    id: index + 1,
    sku: `VNT-${pad(index + 1, 3)}`,
    name: product.name,
    category: product.category,
    priceCents: product.priceCents,
    active: index % 9 === 8 ? 0 : 1,
  }));
}

function buildOrders(
  customers: readonly Customer[],
  products: readonly Product[],
): { orders: Order[]; items: OrderItem[] } {
  const rng = mulberry32(0x5eed_1234);
  const orders: Order[] = [];
  const items: OrderItem[] = [];
  let itemId = 1;

  for (let id = 1; id <= 84; id += 1) {
    const customer = pick(rng, customers);
    const roll = rng();
    const status: Order["status"] =
      roll < 0.74
        ? "paid"
        : roll < 0.86
          ? "pending"
          : roll < 0.94
            ? "refunded"
            : "cancelled";
    const channelRoll = rng();
    const channel: Order["channel"] =
      channelRoll < 0.55 ? "web" : channelRoll < 0.85 ? "mobile" : "partner";
    const lineCount = 1 + Math.floor(rng() * 4);
    let totalCents = 0;

    for (let line = 0; line < lineCount; line += 1) {
      const product = pick(rng, products);
      const quantity = 1 + Math.floor(rng() * 3);
      const unitPriceCents = product.priceCents;
      totalCents += quantity * unitPriceCents;
      items.push({
        id: itemId,
        orderId: id,
        productId: product.id,
        quantity,
        unitPriceCents,
      });
      itemId += 1;
    }

    orders.push({
      id,
      customerId: customer.id,
      orderDate: isoDay(4 + id * 4 + Math.floor(rng() * 3)),
      status,
      channel,
      totalCents,
    });
  }

  return { orders, items };
}

function buildAgents(): Agent[] {
  return AGENTS.map((agent, index) => ({
    id: index + 1,
    name: agent.name,
    team: agent.team,
    region: agent.region,
  }));
}

function buildTickets(agents: readonly Agent[]): {
  tickets: Ticket[];
  messages: TicketMessage[];
} {
  const rng = mulberry32(0x0bad_c0de);
  const tickets: Ticket[] = [];
  const messages: TicketMessage[] = [];
  let messageId = 1;

  for (let id = 1; id <= 60; id += 1) {
    const statusRoll = rng();
    const status: Ticket["status"] =
      statusRoll < 0.46
        ? "resolved"
        : statusRoll < 0.68
          ? "open"
          : statusRoll < 0.88
            ? "pending"
            : "reopened";
    const priorityRoll = rng();
    const priority: Ticket["priority"] =
      priorityRoll < 0.08
        ? "urgent"
        : priorityRoll < 0.3
          ? "high"
          : priorityRoll < 0.78
            ? "normal"
            : "low";
    const openedDay = 150 + id * 3 + Math.floor(rng() * 3);
    const openedAt = isoDay(openedDay);
    const closedAt =
      status === "resolved" ? isoDay(openedDay + 1 + Math.floor(rng() * 8)) : null;
    const satisfaction =
      status === "resolved" && rng() < 0.66
        ? 1 + Math.floor(rng() * 5)
        : null;
    const category =
      priority === "urgent"
        ? pick(rng, ["outage", "security"] as const)
        : pick(rng, [
            "billing",
            "onboarding",
            "platform",
            "how-to",
            "account",
          ] as const);

    const ticket: Ticket = {
      id,
      subject: pick(rng, TICKET_SUBJECTS),
      status,
      priority,
      category,
      agentId: pick(rng, agents).id,
      openedAt,
      closedAt,
      satisfaction,
    };
    tickets.push(ticket);

    messages.push({
      id: messageId,
      ticketId: id,
      sender: "customer",
      body: pick(rng, CUSTOMER_MESSAGES),
      createdAt: `${openedAt}T09:${pad(10 + (id % 40), 2)}:00Z`,
    });
    messageId += 1;

    if (status !== "open" || rng() < 0.4) {
      messages.push({
        id: messageId,
        ticketId: id,
        sender: "agent",
        body: pick(rng, AGENT_MESSAGES),
        createdAt: `${openedAt}T13:${pad(5 + (id % 50), 2)}:00Z`,
      });
      messageId += 1;
    }
  }

  return { tickets, messages };
}

function buildRoles(): Role[] {
  return ROLES.map((role, index) => ({
    id: index + 1,
    ...role,
  }));
}

function buildCandidates(): Candidate[] {
  return FIRST_NAMES.map((first, index) => {
    const last = LAST_NAMES[(index * 7) % LAST_NAMES.length] ?? "Smith";
    return {
      id: index + 1,
      name: `${first} ${last}`,
      email: `${slugify(first)}.${slugify(last)}@example.com`,
      source: SOURCES[index % SOURCES.length] ?? "linkedin",
      yearsExperience: 1 + ((index * 5) % 14),
      appliedAt: isoDay(200 + index * 4),
    };
  });
}

function buildApplications(
  roles: readonly Role[],
  candidates: readonly Candidate[],
): { applications: Application[]; interviews: Interview[] } {
  const rng = mulberry32(0xc0ff_ee11);
  const applications: Application[] = [];
  const interviews: Interview[] = [];
  const used = new Set<string>();
  let applicationId = 1;
  let interviewId = 1;

  while (applications.length < 42) {
    const role = pick(rng, roles);
    const candidate = pick(rng, candidates);
    const key = `${role.id}:${candidate.id}`;
    if (used.has(key)) continue;
    used.add(key);

    const stageRoll = rng();
    const stage: Application["stage"] =
      stageRoll < 0.16
        ? "applied"
        : stageRoll < 0.38
          ? "screen"
          : stageRoll < 0.62
            ? "interview"
            : stageRoll < 0.74
              ? "offer"
              : stageRoll < 0.9
                ? "rejected"
                : "hired";
    const updatedDay = 250 + applications.length * 2 + Math.floor(rng() * 4);

    applications.push({
      id: applicationId,
      roleId: role.id,
      candidateId: candidate.id,
      stage,
      score: 55 + Math.floor(rng() * 44),
      updatedAt: isoDay(updatedDay),
    });

    if (stage === "interview" || stage === "offer" || stage === "hired") {
      const outcomeRoll = rng();
      interviews.push({
        id: interviewId,
        applicationId,
        interviewer: pick(rng, INTERVIEWERS),
        scheduledAt: `${isoDay(updatedDay + 2)}T${pad(9 + (interviewId % 8), 2)}:30:00Z`,
        outcome:
          stage === "hired"
            ? "pass"
            : outcomeRoll < 0.5
              ? "pending"
              : outcomeRoll < 0.8
                ? "pass"
                : outcomeRoll < 0.93
                  ? "fail"
                  : "no_show",
      });
      interviewId += 1;
    }

    applicationId += 1;
  }

  return { applications, interviews };
}

function prepareDatabase(path: string): Database.Database {
  mkdirSync(dirname(path), { recursive: true });
  for (const suffix of ["", "-wal", "-shm", "-journal"]) {
    const candidate = `${path}${suffix}`;
    if (existsSync(candidate)) rmSync(candidate);
  }

  const db = new Database(path);
  db.pragma("journal_mode = DELETE");
  db.pragma("foreign_keys = ON");
  return db;
}

function seedCommerce(path: string): number {
  const db = prepareDatabase(path);
  try {
    db.exec(`
      CREATE TABLE customers (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        country TEXT NOT NULL,
        segment TEXT NOT NULL CHECK (segment IN ('consumer', 'small_business', 'enterprise')),
        created_at TEXT NOT NULL
      );
      CREATE TABLE products (
        id INTEGER PRIMARY KEY,
        sku TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
        active INTEGER NOT NULL CHECK (active IN (0, 1))
      );
      CREATE TABLE orders (
        id INTEGER PRIMARY KEY,
        customer_id INTEGER NOT NULL REFERENCES customers(id),
        order_date TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('paid', 'pending', 'refunded', 'cancelled')),
        channel TEXT NOT NULL CHECK (channel IN ('web', 'mobile', 'partner')),
        total_cents INTEGER NOT NULL CHECK (total_cents >= 0)
      );
      CREATE TABLE order_items (
        id INTEGER PRIMARY KEY,
        order_id INTEGER NOT NULL REFERENCES orders(id),
        product_id INTEGER NOT NULL REFERENCES products(id),
        quantity INTEGER NOT NULL CHECK (quantity > 0),
        unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0)
      );
      CREATE INDEX idx_orders_customer ON orders(customer_id);
      CREATE INDEX idx_orders_date ON orders(order_date);
      CREATE INDEX idx_items_order ON order_items(order_id);
      CREATE INDEX idx_items_product ON order_items(product_id);
    `);

    const customers = buildCustomers();
    const products = buildProducts();
    const { orders, items } = buildOrders(customers, products);

    const insertCustomer = db.prepare(
      `INSERT INTO customers (id, name, email, country, segment, created_at)
       VALUES (@id, @name, @email, @country, @segment, @createdAt)`,
    );
    const insertProduct = db.prepare(
      `INSERT INTO products (id, sku, name, category, price_cents, active)
       VALUES (@id, @sku, @name, @category, @priceCents, @active)`,
    );
    const insertOrder = db.prepare(
      `INSERT INTO orders (id, customer_id, order_date, status, channel, total_cents)
       VALUES (@id, @customerId, @orderDate, @status, @channel, @totalCents)`,
    );
    const insertItem = db.prepare(
      `INSERT INTO order_items (id, order_id, product_id, quantity, unit_price_cents)
       VALUES (@id, @orderId, @productId, @quantity, @unitPriceCents)`,
    );

    db.transaction(() => {
      for (const customer of customers) insertCustomer.run(customer);
      for (const product of products) insertProduct.run(product);
      for (const order of orders) insertOrder.run(order);
      for (const item of items) insertItem.run(item);
    })();

    return customers.length + products.length + orders.length + items.length;
  } finally {
    db.close();
  }
}

function seedSupport(path: string): number {
  const db = prepareDatabase(path);
  try {
    db.exec(`
      CREATE TABLE agents (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        team TEXT NOT NULL CHECK (team IN ('onboarding', 'billing', 'platform', 'success')),
        region TEXT NOT NULL CHECK (region IN ('EMEA', 'AMER', 'APAC'))
      );
      CREATE TABLE tickets (
        id INTEGER PRIMARY KEY,
        subject TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('open', 'pending', 'resolved', 'reopened')),
        priority TEXT NOT NULL CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
        category TEXT NOT NULL,
        agent_id INTEGER NOT NULL REFERENCES agents(id),
        opened_at TEXT NOT NULL,
        closed_at TEXT,
        satisfaction INTEGER CHECK (satisfaction BETWEEN 1 AND 5)
      );
      CREATE TABLE ticket_messages (
        id INTEGER PRIMARY KEY,
        ticket_id INTEGER NOT NULL REFERENCES tickets(id),
        sender TEXT NOT NULL CHECK (sender IN ('customer', 'agent')),
        body TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX idx_tickets_agent ON tickets(agent_id);
      CREATE INDEX idx_tickets_opened ON tickets(opened_at);
      CREATE INDEX idx_messages_ticket ON ticket_messages(ticket_id);
    `);

    const agents = buildAgents();
    const { tickets, messages } = buildTickets(agents);

    const insertAgent = db.prepare(
      `INSERT INTO agents (id, name, team, region)
       VALUES (@id, @name, @team, @region)`,
    );
    const insertTicket = db.prepare(
      `INSERT INTO tickets (id, subject, status, priority, category, agent_id, opened_at, closed_at, satisfaction)
       VALUES (@id, @subject, @status, @priority, @category, @agentId, @openedAt, @closedAt, @satisfaction)`,
    );
    const insertMessage = db.prepare(
      `INSERT INTO ticket_messages (id, ticket_id, sender, body, created_at)
       VALUES (@id, @ticketId, @sender, @body, @createdAt)`,
    );

    db.transaction(() => {
      for (const agent of agents) insertAgent.run(agent);
      for (const ticket of tickets) insertTicket.run(ticket);
      for (const message of messages) insertMessage.run(message);
    })();

    return agents.length + tickets.length + messages.length;
  } finally {
    db.close();
  }
}

function seedRecruiting(path: string): number {
  const db = prepareDatabase(path);
  try {
    db.exec(`
      CREATE TABLE roles (
        id INTEGER PRIMARY KEY,
        title TEXT NOT NULL,
        department TEXT NOT NULL,
        location TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('open', 'closed', 'paused')),
        opened_at TEXT NOT NULL
      );
      CREATE TABLE candidates (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        source TEXT NOT NULL CHECK (source IN ('linkedin', 'referral', 'job_board', 'community')),
        years_experience INTEGER NOT NULL CHECK (years_experience >= 0),
        applied_at TEXT NOT NULL
      );
      CREATE TABLE applications (
        id INTEGER PRIMARY KEY,
        role_id INTEGER NOT NULL REFERENCES roles(id),
        candidate_id INTEGER NOT NULL REFERENCES candidates(id),
        stage TEXT NOT NULL CHECK (stage IN ('applied', 'screen', 'interview', 'offer', 'rejected', 'hired')),
        score INTEGER NOT NULL CHECK (score BETWEEN 0 AND 100),
        updated_at TEXT NOT NULL,
        UNIQUE (role_id, candidate_id)
      );
      CREATE TABLE interviews (
        id INTEGER PRIMARY KEY,
        application_id INTEGER NOT NULL REFERENCES applications(id),
        interviewer TEXT NOT NULL,
        scheduled_at TEXT NOT NULL,
        outcome TEXT NOT NULL CHECK (outcome IN ('pending', 'pass', 'fail', 'no_show'))
      );
      CREATE INDEX idx_applications_role ON applications(role_id);
      CREATE INDEX idx_applications_candidate ON applications(candidate_id);
      CREATE INDEX idx_interviews_application ON interviews(application_id);
    `);

    const roles = buildRoles();
    const candidates = buildCandidates();
    const { applications, interviews } = buildApplications(roles, candidates);

    const insertRole = db.prepare(
      `INSERT INTO roles (id, title, department, location, status, opened_at)
       VALUES (@id, @title, @department, @location, @status, @openedAt)`,
    );
    const insertCandidate = db.prepare(
      `INSERT INTO candidates (id, name, email, source, years_experience, applied_at)
       VALUES (@id, @name, @email, @source, @yearsExperience, @appliedAt)`,
    );
    const insertApplication = db.prepare(
      `INSERT INTO applications (id, role_id, candidate_id, stage, score, updated_at)
       VALUES (@id, @roleId, @candidateId, @stage, @score, @updatedAt)`,
    );
    const insertInterview = db.prepare(
      `INSERT INTO interviews (id, application_id, interviewer, scheduled_at, outcome)
       VALUES (@id, @applicationId, @interviewer, @scheduledAt, @outcome)`,
    );

    db.transaction(() => {
      for (const role of roles) insertRole.run(role);
      for (const candidate of candidates) insertCandidate.run(candidate);
      for (const application of applications) insertApplication.run(application);
      for (const interview of interviews) insertInterview.run(interview);
    })();

    return (
      roles.length + candidates.length + applications.length + interviews.length
    );
  } finally {
    db.close();
  }
}

const SEED_FUNCTIONS: Record<DatabaseName, (path: string) => number> = {
  commerce: seedCommerce,
  support: seedSupport,
  recruiting: seedRecruiting,
};

function databasePath(config: Config, name: DatabaseName): string {
  if (name === "commerce" && config.databasePath) return config.databasePath;
  const definition = DATABASES.find((database) => database.name === name);
  if (!definition) throw new Error(`Unknown demo database: ${name}`);
  return join(config.dbDir, definition.file);
}

export function seedDemoData(config: Config): SeedResult {
  const databases = DATABASES.map((definition) => {
    const path = databasePath(config, definition.name);
    const rows = SEED_FUNCTIONS[definition.name](path);
    return { name: definition.name, path, rows };
  });

  mkdirSync(config.contentDir, { recursive: true });
  const documents = DEMO_DOCUMENTS.map((document) => {
    const path = join(config.contentDir, `${document.slug}.md`);
    writeFileSync(path, renderDocument(document), "utf8");
    return { slug: document.slug, path };
  });

  return {
    dbDir: config.dbDir,
    contentDir: config.contentDir,
    databases,
    documents,
  };
}
