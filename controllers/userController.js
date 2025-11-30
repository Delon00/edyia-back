import express from "express";
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const router = express.Router();

/**
 * GET /user/:id
 * Récupère un utilisateur + ses jetons + ses transactions
 */
router.get("/getUser/:id", async (req, res) => {
  try {
    const id = req.params.id;

    
    const user = await prisma.user.findUnique({
      where: { id },
      include: {
        jetons: true,
        transactions: true,
      },
    });
    console.log(user.jetons);

    if (!user) return res.status(404).json({ message: "Utilisateur introuvable." });

    return res.json(user);
  } catch (error) {
    console.error("Erreur GET /getUser:", error);
    return res.status(500).json({ message: "Erreur serveur." });
  }
});

/**
 * GET /user
 * Liste tous les utilisateurs
 */
router.get("/", async (req, res) => {
  try {
    const users = await prisma.user.findMany({
      include: {
        jetons: true,
        transactions: true,
      },
    });

    return res.json(users);
  } catch (error) {
    console.error("Erreur GET /user:", error);
    return res.status(500).json({ message: "Erreur serveur." });
  }
});

/**
 * PUT /user/:id
 * Mise à jour utilisateur
 */
router.put("/:id", async (req, res) => {
  try {
    const id = req.params.id;

    const updated = await prisma.user.update({
      where: { id },
      data: { ...req.body },
    });

    return res.json(updated);
  } catch (error) {
    console.error("Erreur PUT /user:", error);
    return res.status(500).json({ message: "Erreur serveur." });
  }
});

/**
 * DELETE /user/:id
 */
router.delete("/:id", async (req, res) => {
  try {
    const id = req.params.id;

    await prisma.user.delete({
      where: { id },
    });

    return res.json({ message: "Utilisateur supprimé." });
  } catch (error) {
    console.error("Erreur DELETE /user:", error);
    return res.status(500).json({ message: "Erreur serveur." });
  }
});

export default router;
