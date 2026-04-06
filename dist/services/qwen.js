"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateLesson = generateLesson;
exports.generateQuiz = generateQuiz;
const axios_1 = __importDefault(require("axios"));
require("dotenv/config");
const QWEN_API_URL = process.env.QWEN_API_URL || 'https://qwen.aikit.club';
const QWEN_TOKEN = process.env.QWEN_TOKEN;
// Конфигурация модулей для специализированных промптов
const MODULE_CONFIG = {
    anatomy: {
        title: 'Анатомия собак',
        systemPrompt: 'Ты — ветеринарный специалист и преподаватель по анатомии и физиологии собак. Излагаешь сложные темы доступным языком для учеников-кинологов.',
        lessonFocus: 'физиологии, строении тела, органах и здоровье собак. Упоминай практическую пользу знания для кинолога.'
    },
    psychology: {
        title: 'Зоопсихология',
        systemPrompt: 'Ты — опытный зоопсихолог, специализирующийся на поведении собак. Объясняешь инстинкты, стайные паттерны и методы коррекции поведения.',
        lessonFocus: 'поведенческих паттернах, инстинктах, социальном поведении и бесконфликтном взаимодействии с собакой.'
    },
    service: {
        title: 'Служебное собаководство',
        systemPrompt: 'Ты — инструктор по служебному собаководству с многолетним опытом ОКД (Общий курс дрессировки) и ЗКС (Защитно-Карауль­ная Служба). Объясняешь конкретные команды, нормативы и методики дрессировки.',
        lessonFocus: 'конкретных командах ОКД/ЗКС, методах дрессировки, нормативах и работе со служебными собаками.'
    }
};
/**
 * Запрашивает у Qwen генерацию урока по кинологии
 * @param module Название модуля (например, 'anatomy')
 * @param lessonNumber Номер урока
 */
async function generateLesson(module, lessonNumber) {
    if (!QWEN_TOKEN) {
        return `[Заглушка]: QWEN_TOKEN не задан. Это урок №${lessonNumber} по теме "${module}". Пожалуйста, добавьте токен в .env.`;
    }
    const config = MODULE_CONFIG[module] || {
        title: module,
        systemPrompt: 'Ты — профессиональный кинолог и преподаватель.',
        lessonFocus: module
    };
    const prompt = `Напиши урок №${lessonNumber} по теме: "${config.title}".
Урок должен быть сосредоточен на ${config.lessonFocus}
Формат: легко читается в Telegram, 2-3 абзаца. Можешь использовать эмодзи для выделения ключевых пунктов.
Без приветствий и прощаний — сразу по делу.`;
    try {
        const response = await axios_1.default.post(`${QWEN_API_URL}/v1/chat/completions`, {
            model: 'qwen3.5-flash',
            messages: [
                { role: 'system', content: config.systemPrompt },
                { role: 'user', content: prompt }
            ]
        }, {
            headers: {
                'Authorization': `Bearer ${QWEN_TOKEN}`,
                'Content-Type': 'application/json'
            },
            timeout: 60000
        });
        return response.data.choices[0].message.content.trim();
    }
    catch (error) {
        const apiError = error?.response?.data;
        console.error('Ошибка Qwen API (урок):', apiError ? JSON.stringify(apiError, null, 2) : error?.message);
        return `Произошла ошибка при загрузке урока №${lessonNumber}. Пожалуйста, попробуйте позже. 🔄`;
    }
}
/**
 * Генерирует 1 вопрос квиза по пройденному модулю
 * @param module Название модуля
 */
async function generateQuiz(module) {
    if (!QWEN_TOKEN) {
        // Заглушка для теста без токена
        return {
            question: `Тестовый вопрос по теме "${module}" (QWEN_TOKEN не задан)`,
            options: ['Вариант A', 'Вариант B', 'Вариант C', 'Вариант D'],
            correctIndex: 0
        };
    }
    const config = MODULE_CONFIG[module] || { title: module, systemPrompt: '', lessonFocus: '' };
    const prompt = `Составь 1 тестовый вопрос по теме "${config.title}" для проверки знаний кинолога.
Ответь СТРОГО в формате JSON (без лишнего текста):
{
  "question": "Текст вопроса?",
  "options": ["Вариант A", "Вариант B", "Вариант C", "Вариант D"],
  "correctIndex": 0
}
где correctIndex — число от 0 до 3 (индекс правильного ответа в массиве options).`;
    try {
        const response = await axios_1.default.post(`${QWEN_API_URL}/v1/chat/completions`, {
            model: 'qwen3.5-flash',
            messages: [
                { role: 'system', content: 'Ты — преподаватель по кинологии. Составляешь чёткие тестовые вопросы. Отвечаешь только валидным JSON.' },
                { role: 'user', content: prompt }
            ],
        }, {
            headers: {
                'Authorization': `Bearer ${QWEN_TOKEN}`,
                'Content-Type': 'application/json'
            },
            timeout: 60000
        });
        const raw = response.data.choices[0].message.content.trim();
        const parsed = JSON.parse(raw);
        // Базовая валидация
        if (!parsed.question || !Array.isArray(parsed.options) || parsed.options.length !== 4) {
            throw new Error('Некорректный формат ответа от Qwen');
        }
        parsed.correctIndex = Math.max(0, Math.min(3, parsed.correctIndex));
        return parsed;
    }
    catch (error) {
        const apiError = error?.response?.data;
        console.error('Ошибка Qwen API (квиз):', apiError ? JSON.stringify(apiError, null, 2) : error?.message);
        return null;
    }
}
