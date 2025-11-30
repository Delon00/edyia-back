import { GoogleGenerativeAI } from '@google/generative-ai';
import { validationResult } from 'express-validator';


import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });


const cleanJSON = (text) => {
    return text.replace(/```json/g, '').replace(/```/g, '').trim();
};

const askController = {
    saveQuizResult: async (req, res) => {
        const { userId, topic, score, total } = req.body;

        try {
            const result = await prisma.quizResult.create({
                data: {
                    userId,
                    topic,
                    score,
                    total
                }
            });
            res.json(result);
        } catch (error) {
            console.error("Erreur sauvegarde quiz:", error);
            res.status(500).json({ error: "Impossible de sauvegarder le résultat." });
        }
    },

    // RÉCUPÉRER L'HISTORIQUE
    getQuizHistory: async (req, res) => {
        const { userId } = req.params;
        try {
            const history = await prisma.quizResult.findMany({
                where: { userId },
                orderBy: { createdAt: 'desc' },
                take: 10 
            });
            res.json(history);
        } catch (error) {
            console.error("Erreur historique quiz:", error);
            res.status(500).json({ error: "Impossible de récupérer l'historique." });
        }
    },

    quiz: async (req, res) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({ errors: errors.array() });
        }

        const { topic, numberOfQuestions } = req.body;

        if (!process.env.GEMINI_API_KEY) {
            return res.status(500).json({ error: 'API token Gemini non défini.' });
        }

        try {
            // MODIFICATION ICI : On demande "answer" (plus simple pour l'IA)
            const prompt = `
                Agis comme un professeur expert. Génère un quiz de ${numberOfQuestions} questions sur le sujet : "${topic}".
                
                Format de réponse attendu : Uniquement un tableau JSON valide.
                Chaque objet du tableau doit avoir cette structure exacte :
                {
                    "question": "L'intitulé de la question",
                    "options": ["Choix A", "Choix B", "Choix C", "Choix D"],
                    "answer": "La copie EXACTE de la bonne réponse présente dans options"
                }
                Ne mets pas de texte avant ou après le JSON.
            `;

            const result = await model.generateContent(prompt);
            const response = await result.response;
            const text = response.text();

            const cleanedText = cleanJSON(text);
            const rawQuizData = JSON.parse(cleanedText);

            const normalizedQuiz = rawQuizData.map(q => ({
                question: q.question,
                options: q.options,
                correctAnswer: q.answer || q.correctAnswer || q.correct_answer || q.options[0]
            }));

            res.json({ quiz: normalizedQuiz });

        } catch (err) {
            console.error("Erreur génération quiz:", err);
            res.status(500).json({ error: `Erreur génération quiz: ${err.message}` });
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
    },

    flashcards: async (req, res) => {
        const { text, userId, courseId, lessonTitle } = req.body;

        if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: 'API token Gemini non défini.' });
        }
        if (!userId || !text) {
        return res.status(400).json({ error: 'Champs "userId" et "text" requis.' });
        }

        try {
        const userJetons = await prisma.jeton.findFirst({
            where: { userId: userId }
        });

        if (!userJetons || userJetons.amount < 10) {
            return res.status(400).json({ error: 'Nombre insuffisant de jetons.' });
        }

        const prompt = `
    Tu es un expert en pédagogie et neuro-éducation.
    À partir du texte suivant, génère des flashcards optimisées pour la mémorisation active.

    CONTENU :
    "${text}"

    CONTRAINTES :
    1. Réponds UNIQUEMENT avec un JSON valide.
    2. Aucune phrase avant ou après.
    3. Format exact :
    [
    {
        "question": "Question courte, précise",
        "answer": "Réponse courte et claire"
    }
    ]

    RÈGLES :
    - Entre 8 et 20 flashcards selon la richesse du contenu.
    - Questions ciblées sur les concepts clés.
    - Réponses simples, sans phrase longue.
        `;

        const result = await model.generateContent(prompt);
        const response = await result.response;
        const raw = response.text();

        const cleaned = cleanJSON(raw);
        const flashcards = JSON.parse(cleaned);

        // Optionnel : créer une Lesson si lessonTitle fourni
        let lesson = null;
        if (lessonTitle) {
            lesson = await prisma.lesson.create({
            data: {
                title: lessonTitle,
                text,
                userId,
                courseId: courseId || null
            }
            });
        }

        const created = await Promise.all(
            flashcards.map((fc) =>
            prisma.flashcard.create({
                data: {
                question: fc.question,
                answer: fc.answer,
                userId,
                courseId: courseId || null,
                lessonId: lesson ? lesson.id : null
                }
            })
            )
        );

        await prisma.jeton.update({
            where: { id: userJetons.id },
            data: { amount: { decrement: 10 } }
        });

        res.json({ flashcards: created });
        } catch (err) {
        console.error("Erreur generation flashcards:", err);
        res.status(500).json({ error: 'Erreur lors de la génération des flashcards.' });
        }
    },
    // 5) FLASHCARDS À PARTIR D’UN COURS (Course.content)
    
    flashcardsFromCourse: async (req, res) => {
        const { courseId, userId } = req.body;

        if (!courseId || !userId) {
        return res.status(400).json({ error: '"courseId" et "userId" requis.' });
        }
        if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: 'API token Gemini non défini.' });
        }

        try {
        const course = await prisma.course.findUnique({
            where: { id: courseId }
        });

        if (!course) {
            return res.status(404).json({ error: 'Cours introuvable.' });
        }

        req.body.text = course.content;
        req.body.lessonTitle = `Flashcards - ${course.title}`;
        return askController.flashcards(req, res);
        } catch (err) {
        console.error("Erreur flashcardsFromCourse:", err);
        res.status(500).json({ error: 'Erreur lors de la génération des flashcards à partir du cours.' });
        }
    },

    
    // 6) RÉSUMÉ AVANCÉ + BULLETS + ELI5
    
    advancedSummary: async (req, res) => {
        const { text } = req.body;

        if (!text) {
        return res.status(400).json({ error: '"text" requis.' });
        }
        if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: 'API token Gemini non défini.' });
        }

        try {
        const prompt = `
    Tu es un expert en pédagogie.
    À partir du texte suivant, produis un JSON avec plusieurs champs :

    TEXTE :
    "${text}"

    FORMAT DE SORTIE (JSON strict) :
    {
    "short": "Résumé très court (2-3 phrases)",
    "medium": "Résumé intermédiaire (1 paragraphe)",
    "long": "Résumé détaillé (2 à 4 paragraphes)",
    "bullet_points": ["Point clé 1", "Point clé 2", "Point clé 3"],
    "eli5": "Explication simple pour un enfant de 10 ans"
    }

    Ne renvoie que le JSON, rien d'autre.
        `;

        const result = await model.generateContent(prompt);
        const response = await result.response;
        const raw = response.text();

        const cleaned = cleanJSON(raw);
        const summary = JSON.parse(cleaned);

        res.json({ summary });
        } catch (err) {
        console.error("Erreur advancedSummary:", err);
        res.status(500).json({ error: 'Erreur lors de la génération du résumé avancé.' });
        }
    },

    
    // 7) ELI5 DIRECT (explication simple)
    
    eli5: async (req, res) => {
        const { text } = req.body;

        if (!text) {
        return res.status(400).json({ error: '"text" requis.' });
        }
        if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: 'API token Gemini non défini.' });
        }

        try {
        const prompt = `
    Explique le texte suivant de manière extrêmement simple, comme à un enfant de 10 ans.
    TEXTE :
    "${text}"
        `;

        const result = await model.generateContent(prompt);
        const response = await result.response;
        const explanation = response.text();

        res.json({ eli5: explanation });
        } catch (err) {
        console.error("Erreur ELI5:", err);
        res.status(500).json({ error: 'Erreur lors de la génération de l’explication ELI5.' });
        }
    },

    
    // 8) STUDY PLAN (PLANNING D’ÉTUDE IA)
    
    studyPlan: async (req, res) => {
        const { userId, title, goal, timeframe, hoursPerWeek } = req.body;

        if (!userId || !goal) {
        return res.status(400).json({ error: '"userId" et "goal" sont requis.' });
        }
        if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: 'API token Gemini non défini.' });
        }

        try {
        const userJetons = await prisma.jeton.findFirst({
            where: { userId }
        });

        if (!userJetons || userJetons.amount < 12) {
            return res.status(400).json({ error: 'Nombre insuffisant de jetons.' });
        }

        const prompt = `
    Tu es un coach d'apprentissage basé sur la répétition espacée.
    Crée un planning d'étude structuré pour l'objectif suivant :

    Objectif : "${goal}"
    Période : "${timeframe || '4 semaines'}"
    Temps disponible par semaine : "${hoursPerWeek || '5'}" heures

    FORMAT DE SORTIE (JSON strict uniquement) :
    {
    "weeks": [
        {
        "week": 1,
        "focus": "Thème principal de la semaine",
        "days": [
            {
            "day": "Lundi",
            "tasks": [
                "Tâche 1",
                "Tâche 2"
            ]
            }
        ]
        }
    ],
    "tips": ["Conseil 1", "Conseil 2"]
    }

    Ne renvoie que du JSON, rien d'autre.
        `;

        const result = await model.generateContent(prompt);
        const response = await result.response;
        const raw = response.text();
        const cleaned = cleanJSON(raw);
        const planJSON = JSON.parse(cleaned);

        const studyPlan = await prisma.studyPlan.create({
            data: {
            userId,
            title: title || `Planning - ${goal}`,
            content: JSON.stringify(planJSON)
            }
        });

        await prisma.jeton.update({
            where: { id: userJetons.id },
            data: { amount: { decrement: 12 } }
        });

        res.json({ studyPlan });
        } catch (err) {
        console.error("Erreur studyPlan:", err);
        res.status(500).json({ error: 'Erreur lors de la génération du planning d’étude.' });
        }
    }
};

export default askController;