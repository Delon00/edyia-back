import { Pool, neonConfig } from '@neondatabase/serverless';
import { PrismaNeon } from '@prisma/adapter-neon';
import { PrismaClient } from '@prisma/client';
import ws from 'ws';

// 1. Config WebSocket
neonConfig.webSocketConstructor = ws;

// 2. Config Pool Neon
const connectionString = process.env.DATABASE_URL;

const pool = new Pool({ connectionString });

// CORRECTION : On retire "as any" car c'est du TypeScript. 
// En JS, on passe l'objet directement.
const adapter = new PrismaNeon(pool);

// 3. Singleton (Version JavaScript)
const globalForPrisma = global;

export const prisma = globalForPrisma.prisma || new PrismaClient({ adapter });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}