import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import argon2 from "argon2";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL не задан");
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL })
});
const rl = createInterface({ input: stdin, output: stdout });
const command = process.argv[2];

async function ask(label: string) {
  return (await rl.question(`${label}: `)).trim();
}

try {
  if (command === "list") {
    const users = await prisma.account.findMany({
      select: { uuid: true, nickname: true, enabled: true, createdAt: true },
      orderBy: { nickname: "asc" }
    });
    console.table(users);
  } else if (command === "create") {
    const nickname = await ask("Никнейм");
    const password = await ask("Пароль (ввод виден)");
    if (nickname.length < 3 || password.length < 8) throw new Error("Никнейм или пароль слишком короткий");
    await prisma.account.create({
      data: { nickname, passwordHash: await argon2.hash(password, { type: argon2.argon2id }) }
    });
    console.log(`Аккаунт ${nickname} создан.`);
  } else if (["enable", "disable"].includes(command)) {
    const nickname = await ask("Никнейм");
    await prisma.account.update({ where: { nickname }, data: { enabled: command === "enable" } });
    console.log(`Аккаунт ${nickname}: ${command === "enable" ? "включён" : "отключён"}.`);
  } else if (command === "password") {
    const nickname = await ask("Никнейм");
    const password = await ask("Новый пароль (ввод виден)");
    if (password.length < 8) throw new Error("Пароль должен содержать минимум 8 символов");
    await prisma.account.update({
      where: { nickname },
      data: { passwordHash: await argon2.hash(password, { type: argon2.argon2id }) }
    });
    console.log(`Пароль ${nickname} изменён.`);
  } else {
    throw new Error("Команды: create, disable, enable, password, list");
  }
} finally {
  rl.close();
  await prisma.$disconnect();
}
