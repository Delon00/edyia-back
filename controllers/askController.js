import { GoogleGenerativeAI } from '@google/generative-ai';
import { validationResult } from 'express-validator';

import {prisma} from '../prisma/prisma.service.js';

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });


const cleanJSON = (text) => {
    return text.replace(/```json/g, '').replace(/```/g, '').trim();
};

const askController = {

    quiz: async (req, res) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({ errors: errors.array() });
        }

        const { topic, numberOfQuestions } = req.body;
        console.log('Données reçues pour le quiz:', { topic, numberOfQuestions });

        if (!process.env.GEMINI_API_KEY) {
            return res.status(500).json({ error: 'API token Gemini non défini.' });
        }

        try {
            // Prompt unique : On demande à Gemini de générer le quiz directement en JSON
            const prompt = `
                Agis comme un professeur expert. Génère un quiz de ${numberOfQuestions} questions sur le sujet : "${topic}".
                
                Format de réponse attendu : Uniquement un tableau JSON valide.
                Chaque objet du tableau doit avoir cette structure :
                {
                    "question": "L'intitulé de la question",
                    "options": ["Choix A", "Choix B", "Choix C", "Choix D"],
                    "answer": "La bonne réponse exacte"
                }
                Ne mets pas de texte avant ou après le JSON.
            `;

            const result = await model.generateContent(prompt);
            const response = await result.response;
            const text = response.text();

            // Nettoyage et parsing
            const cleanedText = cleanJSON(text);
            const quizData = JSON.parse(cleanedText);

            res.json({ quiz: quizData });

        } catch (err) {
            console.error("Erreur lors de la génération du quiz avec Gemini :", err);
            res.status(500).json({ error: `Erreur lors de la génération du quiz: ${err.message}` });
        }
    },

    summary: async (req, res) => {
        const { text } = req.body;

        if (!process.env.GEMINI_API_KEY) {
            return res.status(500).json({ error: 'API token Gemini non défini.' });
        }

        try {
            const prompt = `Fais un résumé concis et clair du texte suivant :\n\n"${text}"`;

            const result = await model.generateContent(prompt);
            const response = await result.response;
            const summaryText = response.text();

            res.json({ summary: summaryText });

        } catch (err) {
            console.error("Erreur lors du résumé avec Gemini :", err);
            res.status(500).json({ error: 'Erreur lors de la génération du résumé.' });
        }
    },

    expliq: async (req, res) => {
        const { context, question, userId } = req.body;

        // 1. Vérifications initiales (Erreur JSON classique si ça échoue ici)
        if (!process.env.GEMINI_API_KEY) {
            return res.status(500).json({ error: 'API token Gemini non défini.' });
        }

        try {
            const userJetons = await prisma.jeton.findFirst({
                where: { userId: userId }
            });

            if (!userJetons || userJetons.amount < 15) {
                return res.status(400).json({ error: 'Nombre insuffisant de jetons 🥲.' });
            }

            res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            res.setHeader('Transfer-Encoding', 'chunked');

            const prompt = `
                Contexte : "${context}"
                Question : "${question}"
                
                Instructions de réponse :
                1. Réponds de manière pédagogique, fluide et chaleureuse.
                2. STRUCTURE STRICTE : N'utilise AUCUNE syntaxe Markdown.
                - Interdit d'utiliser ** (gras).
                - Interdit d'utiliser # (titres).
                - Interdit d'utiliser --- (lignes).
                3. Utilise simplement des sauts de ligne pour séparer les paragraphes et aérer le texte.
                4. Fais des phrases courtes et claires.
            `;

            const result = await model.generateContentStream(prompt);

            let fullResponse = ""; 


            for await (const chunk of result.stream) {
                const chunkText = chunk.text();
                fullResponse += chunkText;
                res.write(chunkText);
            }


            res.end();

            await prisma.jeton.update({
                where: { id: userJetons.id },
                data: { amount: { decrement: 15 } }
            });

        } catch (err) {
            console.error("Erreur stream:", err);
            if (!res.headersSent) {
                res.status(500).json({ error: `Erreur: ${err.message}` });
            } else {
                res.end();
            }
        }
    }
};

export default askController;