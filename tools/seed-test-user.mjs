import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import argon2 from "argon2";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL })
});

const nickname = "testplayer";
const password = "testpass123";
const existing = await prisma.account.findUnique({ where: { nickname } });
if (!existing) {
  await prisma.account.create({
    data: { nickname, passwordHash: await argon2.hash(password, { type: argon2.argon2id }) }
  });
  console.log("created", nickname);
} else {
  console.log("exists", nickname);
}
await prisma.$disconnect();
