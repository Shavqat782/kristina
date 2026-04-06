"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const telegraf_1 = require("telegraf");
require("dotenv/config");
const db_1 = __importDefault(require("./db"));
const qwen_1 = require("./services/qwen");
const token = process.env.TELEGRAM_BOT_TOKEN || process.env.BOT_TOKEN;
if (!token)
    throw new Error('TELEGRAM_BOT_TOKEN не найден в .env');
const bot = new telegraf_1.Telegraf(token);
// Временное хранилище активных квизов в памяти (MVP)
const activeQuizzes = new Map();
// ─── Вспомогательные функции ─────────────────────────────────────────────────
async function getOrGenerateLesson(moduleName, orderIndex) {
    const existingLesson = db_1.default.prepare('SELECT content FROM lessons WHERE module = ? AND order_index = ?').get(moduleName, orderIndex);
    if (existingLesson) {
        return existingLesson.content;
    }
    const content = await (0, qwen_1.generateLesson)(moduleName, orderIndex);
    db_1.default.prepare('INSERT INTO lessons (module, order_index, title, content) VALUES (?, ?, ?, ?)').run(moduleName, orderIndex, `Урок ${orderIndex}`, content);
    return content;
}
function getDbUserId(telegramId) {
    const user = db_1.default.prepare('SELECT id FROM users WHERE telegram_id = ?')
        .get(telegramId);
    return user ? user.id : null;
}
function getModuleTitle(module) {
    const titles = {
        anatomy: '🦴 Анатомия',
        psychology: '🧠 Зоопсихология',
        service: '🐕 Служебное собаководство'
    };
    return titles[module] || module;
}
// ─── Главное меню ─────────────────────────────────────────────────────────────
const getMainMenu = () => telegraf_1.Markup.inlineKeyboard([
    [telegraf_1.Markup.button.callback('🧠 Зоопсихология', 'module_psychology')],
    [telegraf_1.Markup.button.callback('🦴 Анатомия', 'module_anatomy')],
    [telegraf_1.Markup.button.callback('🐕 Служебное собаководство', 'module_service')],
    [telegraf_1.Markup.button.callback('👤 Мой профиль', 'my_profile')]
]);
// ─── /start ───────────────────────────────────────────────────────────────────
bot.start((ctx) => {
    const telegramId = ctx.from.id;
    const firstName = ctx.from.first_name;
    const userExists = db_1.default.prepare('SELECT id FROM users WHERE telegram_id = ?').get(telegramId);
    if (!userExists) {
        db_1.default.prepare('INSERT INTO users (telegram_id, first_name) VALUES (?, ?)').run(telegramId, firstName);
    }
    return ctx.reply(`Привет, ${firstName}! 🐾\nЯ — твой ИИ-наставник по кинологии.\n\nВыбери раздел для изучения:`, getMainMenu());
});
// ─── Выбор модуля ────────────────────────────────────────────────────────────
bot.action(/module_(.+)/, async (ctx) => {
    await ctx.answerCbQuery();
    const moduleName = ctx.match[1];
    const lessonIndex = 1;
    await ctx.editMessageText(`⏳ Загружаю урок №${lessonIndex} по разделу "${getModuleTitle(moduleName)}"...`);
    const content = await getOrGenerateLesson(moduleName, lessonIndex);
    const kb = telegraf_1.Markup.inlineKeyboard([
        [
            telegraf_1.Markup.button.callback('🏠 Меню', 'back_to_main'),
            telegraf_1.Markup.button.callback('Далее ➡️', `lesson_${moduleName}_${lessonIndex + 1}`)
        ]
    ]);
    return ctx.editMessageText(`📚 *${getModuleTitle(moduleName)}* | Урок ${lessonIndex}\n\n${content}`, { parse_mode: 'Markdown', ...kb });
});
// ─── Навигация по урокам ──────────────────────────────────────────────────────
bot.action(/lesson_(.+?)_(\d+)/, async (ctx) => {
    await ctx.answerCbQuery();
    const moduleName = ctx.match[1];
    const lessonIndex = parseInt(ctx.match[2], 10);
    await ctx.editMessageText(`⏳ Загружаю урок №${lessonIndex}...`);
    const content = await getOrGenerateLesson(moduleName, lessonIndex);
    const row1 = [];
    if (lessonIndex > 1) {
        row1.push(telegraf_1.Markup.button.callback('⬅️ Назад', `lesson_${moduleName}_${lessonIndex - 1}`));
    }
    row1.push(telegraf_1.Markup.button.callback('🏠 Меню', 'back_to_main'));
    const rows = [row1];
    if (lessonIndex < 5) {
        row1.push(telegraf_1.Markup.button.callback('Далее ➡️', `lesson_${moduleName}_${lessonIndex + 1}`));
    }
    else {
        rows.push([telegraf_1.Markup.button.callback('📝 Пройти квиз', `quiz_${moduleName}`)]);
    }
    return ctx.editMessageText(`📚 *${getModuleTitle(moduleName)}* | Урок ${lessonIndex}\n\n${content}`, { parse_mode: 'Markdown', ...telegraf_1.Markup.inlineKeyboard(rows) });
});
// ─── Квиз: генерация вопроса ──────────────────────────────────────────────────
bot.action(/quiz_(.+)/, async (ctx) => {
    await ctx.answerCbQuery();
    const moduleName = ctx.match[1];
    const telegramId = ctx.from?.id;
    if (!telegramId)
        return;
    await ctx.editMessageText(`🧩 Генерирую вопрос по разделу "${getModuleTitle(moduleName)}"... ⏳`);
    const quiz = await (0, qwen_1.generateQuiz)(moduleName);
    if (!quiz) {
        return ctx.editMessageText('⚠️ Не удалось сгенерировать вопрос. Попробуйте позже.', telegraf_1.Markup.inlineKeyboard([[telegraf_1.Markup.button.callback('🏠 В меню', 'back_to_main')]]));
    }
    activeQuizzes.set(telegramId, { quiz, moduleName });
    const letters = ['A', 'B', 'C', 'D'];
    const answerButtons = quiz.options.map((option, i) => [
        telegraf_1.Markup.button.callback(`${letters[i]}) ${option}`, `quiz_answer_${moduleName}_${i}`)
    ]);
    answerButtons.push([telegraf_1.Markup.button.callback('🏠 В меню', 'back_to_main')]);
    return ctx.editMessageText(`📝 *Квиз: ${getModuleTitle(moduleName)}*\n\n❓ ${quiz.question}`, { parse_mode: 'Markdown', ...telegraf_1.Markup.inlineKeyboard(answerButtons) });
});
// ─── Квиз: обработка ответа ──────────────────────────────────────────────────
bot.action(/quiz_answer_(.+?)_(\d+)/, async (ctx) => {
    await ctx.answerCbQuery();
    const moduleName = ctx.match[1];
    const selectedIndex = parseInt(ctx.match[2], 10);
    const telegramId = ctx.from?.id;
    if (!telegramId)
        return;
    const activeQuiz = activeQuizzes.get(telegramId);
    if (!activeQuiz) {
        return ctx.editMessageText('⚠️ Квиз устарел или не найден. Начните заново.', telegraf_1.Markup.inlineKeyboard([[telegraf_1.Markup.button.callback('🏠 В меню', 'back_to_main')]]));
    }
    const { quiz } = activeQuiz;
    const isCorrect = selectedIndex === quiz.correctIndex;
    const pointsEarned = isCorrect ? 10 : 0;
    const letters = ['A', 'B', 'C', 'D'];
    const correctLetter = letters[quiz.correctIndex];
    const selectedLetter = letters[selectedIndex];
    activeQuizzes.delete(telegramId);
    const dbUserId = getDbUserId(telegramId);
    if (dbUserId) {
        db_1.default.prepare('INSERT INTO quiz_attempts (user_id, module, question, is_correct, points_earned) VALUES (?, ?, ?, ?, ?)').run(dbUserId, moduleName, quiz.question, isCorrect ? 1 : 0, pointsEarned);
        if (isCorrect) {
            db_1.default.prepare('UPDATE users SET score = score + ? WHERE telegram_id = ?').run(pointsEarned, telegramId);
        }
    }
    const resultText = isCorrect
        ? `✅ *Верно!* Вы ответили "${selectedLetter}" — правильно!\n\n+${pointsEarned} баллов к вашему счёту 🏆`
        : `❌ *Неверно!* Вы ответили "${selectedLetter}", а правильный ответ — "${correctLetter}".\n\n_Не сдавайтесь, продолжайте учиться!_`;
    const kb = telegraf_1.Markup.inlineKeyboard([
        [telegraf_1.Markup.button.callback('🔄 Ещё квиз', `quiz_${moduleName}`)],
        [telegraf_1.Markup.button.callback('📚 Продолжить уроки', `lesson_${moduleName}_5`)],
        [telegraf_1.Markup.button.callback('🏠 В главное меню', 'back_to_main')]
    ]);
    return ctx.editMessageText(`📝 *Квиз: ${getModuleTitle(moduleName)}*\n\n${resultText}\n\n❓ *Вопрос:* ${quiz.question}\n🎯 *Правильный ответ:* ${correctLetter}) ${quiz.options[quiz.correctIndex]}`, { parse_mode: 'Markdown', ...kb });
});
// ─── Профиль ──────────────────────────────────────────────────────────────────
bot.action('my_profile', async (ctx) => {
    await ctx.answerCbQuery();
    const telegramId = ctx.from?.id;
    const user = db_1.default.prepare('SELECT score, rank, first_name FROM users WHERE telegram_id = ?')
        .get(telegramId);
    if (!user) {
        return ctx.editMessageText('Профиль не найден. Нажмите /start для регистрации.');
    }
    const dbUserId = getDbUserId(telegramId);
    const quizStats = dbUserId
        ? db_1.default.prepare('SELECT COUNT(*) as total, SUM(is_correct) as correct FROM quiz_attempts WHERE user_id = ?')
            .get(dbUserId)
        : { total: 0, correct: 0 };
    const accuracy = quizStats.total > 0
        ? Math.round((quizStats.correct / quizStats.total) * 100)
        : 0;
    const profileText = `👤 *Профиль: ${user.first_name}*\n\n` +
        `🏅 Ранг: ${user.rank}\n` +
        `🏆 Баллов: ${user.score}\n\n` +
        `📝 *Квизы:*\n` +
        `   Пройдено: ${quizStats.total}\n` +
        `   Правильных: ${quizStats.correct || 0}\n` +
        `   Точность: ${accuracy}%`;
    return ctx.editMessageText(profileText, {
        parse_mode: 'Markdown',
        ...telegraf_1.Markup.inlineKeyboard([[telegraf_1.Markup.button.callback('⬅️ В главное меню', 'back_to_main')]])
    });
});
// ─── Возврат в главное меню ───────────────────────────────────────────────────
bot.action('back_to_main', async (ctx) => {
    await ctx.answerCbQuery();
    return ctx.editMessageText('Главное меню 🐾\nВыбери раздел для изучения:', getMainMenu());
});
// ─── Глобальный обработчик ошибок ───────────────────────────────────────────
bot.catch((err, ctx) => {
    const e = err;
    // Игнорируем "query is too old" — это нормально при перезапуске бота
    if (e.message?.includes('query is too old') || e.message?.includes('query ID is invalid')) {
        return;
    }
    console.error(`⚠️ Необработанная ошибка (${ctx.updateType}):`, e.message);
});
// ─── Запуск ───────────────────────────────────────────────────────────────────
bot.launch({ dropPendingUpdates: true }, () => {
    console.log('🐾 Кинологический бот успешно запущен!');
});
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
