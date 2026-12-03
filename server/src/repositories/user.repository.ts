import { prisma } from "../db/prisma.js";

export async function findUserByEmail(email: string) {
  return prisma.users.findUnique({
    where: {
      email,
    },
    // Keep credential login compatible while the additive GitHub-domain
    // migration is being deployed to an existing database.
    select: {
      id: true,
      email: true,
      password_hash: true,
      name: true,
      created_at: true,
    },
  });
}

export async function createUser(
  name: string,
  email: string,
  passwordHash: string,
) {
  return prisma.users.create({
    data: {
      name,
      email,
      password_hash: passwordHash,
    },
    select: {
      id: true,
      email: true,
      name: true,
      created_at: true,
    },
  });
}
