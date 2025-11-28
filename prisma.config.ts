import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma', // Chemin vers ton schema
  datasource: {
    // Prisma CLI utilisera cette URL directe pour les migrations
    url: env('DIRECT_URL'),
  },
});