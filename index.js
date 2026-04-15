// IPv6 timeout xatolarini oldini olish uchun Node.js DNS ni IPv4 ga majburlash
const dns = require('dns');
dns.setDefaultResultOrder('ipv4first');

require('dotenv').config();
const TelegramBot = require('node-telegram-bot-api');

// Asosiy sozlamalar
const BOT_TOKEN = process.env.BOT_TOKEN;
if (!BOT_TOKEN) {
    console.error("XATOLIK: .env faylida BOT_TOKEN topilmadi!");
    process.exit(1);
}

// Botni initsializatsiya qilish (IPv4 majburiy ulanish sozlamasi bilan)
const bot = new TelegramBot(BOT_TOKEN, {
    polling: true,
    request: {
        agentOptions: {
            family: 4 // IPv4 orqali ulanishga majburlash
        }
    }
});

// Cooldown uchun Map (Foydalanuvchi ID -> Oxirgi so'rov vaqti)
const cooldowns = new Map();
const COOLDOWN_MS = 15000; // 15 soniya

/**
 * Ma'lum vaqt kutish uchun yordamchi funksiya
 * @param {number} ms - Millisoniyalar
 */
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Pollinations AI uchun URL yaratish
 * @param {string} prompt - Rasm matni
 * @returns {string} - Tayyor URL
 */
const buildImageUrl = (prompt) => {
    const seed = Math.floor(Math.random() * 1000000000); // Har doim random rasm chiqishi uchun
    const encodedPrompt = encodeURIComponent(prompt.trim());
    return `https://image.pollinations.ai/prompt/${encodedPrompt}?width=1024&height=1024&seed=${seed}&nologo=true&enhance=true`;
};

/**
 * Rasm generatsiya qilish va uni Buffer ko'rinishida qaytarish
 * @param {string} prompt - Rasm matni
 * @param {number} retries - Qayta urinishlar soni
 * @returns {Promise<Buffer>}
 */
const generateImageBuffer = async (prompt, retries = 3) => {
    for (let i = 0; i < retries; i++) {
        try {
            const url = buildImageUrl(prompt);
            const response = await fetch(url); // Node.js 18+ built-in fetch
            
            if (!response.ok) {
                throw new Error(`HTTP xatolik! Status: ${response.status}`);
            }
            
            const arrayBuffer = await response.arrayBuffer();
            return Buffer.from(arrayBuffer); // Telegram ga yuborish uchun Buffer kerak
            
        } catch (error) {
            console.error(`[Pollinations] Urinish ${i + 1}/${retries} muvaffaqiyatsiz: ${error.message}`);
            if (i === retries - 1) {
                throw new Error("Rasmni yuklashning imkoni bo'lmadi. Barcha urinishlar tugadi.");
            }
            await sleep(2000); // Keyingi urinishdan oldin 2 soniya kutish
        }
    }
};

/**
 * Foydalanuvchi uchun cooldown holatini tekshirish
 * @param {number} userId - Foydalanuvchi ID si
 * @returns {boolean} - Ruxsat etilsa true, cheklansa false
 */
const checkCooldown = (userId) => {
    const now = Date.now();
    if (cooldowns.has(userId)) {
        const lastTime = cooldowns.get(userId);
        if (now - lastTime < COOLDOWN_MS) {
            return false;
        }
    }
    cooldowns.set(userId, now);
    return true;
};

/**
 * Asosiy promptni qabul qilib ishlash mantiqi
 * @param {object} msg - Telegram xabar obyekti
 * @param {string} prompt - Foydalanuvchi kiritgan rasm matni
 */
const handlePrompt = async (msg, prompt) => {
    const chatId = msg.chat.id;
    const userId = msg.from.id;

    if (!prompt) return;

    // Cooldown tekshiruvi
    if (!checkCooldown(userId)) {
        return bot.sendMessage(chatId, "⏳ Iltimos biroz kuting. Har bir rasm uchun 15 soniya tanaffus kerak.");
    }

    let waitMsg;
    try {
        waitMsg = await bot.sendMessage(chatId, "🎨 Rasm generatsiya qilinmoqda, iltimos biroz kuting...");
        await bot.sendChatAction(chatId, 'upload_photo');

        // Rasmni olish (3 marta qayta urinish bilan)
        const imageBuffer = await generateImageBuffer(prompt, 3);

        // Rasmni yuborish
        await bot.sendPhoto(chatId, imageBuffer, {
            caption: `✨ So'rovingiz bo'yicha rasm tayyor!\n📝 **Prompt:** ${prompt}`,
            parse_mode: 'Markdown'
        });

    } catch (error) {
        console.error(`[HandlePrompt] Xatolik (Chat ID: ${chatId}):`, error.message);
        bot.sendMessage(chatId, "❌ Kechirasiz, rasmni generatsiya qilishda vaqtinchalik xatolik yuz berdi. Iltimos keyinroq qayta urinib ko'ring.");
    } finally {
        // Kutish xabarini o'chirish (agar mavjud bo'lsa)
        if (waitMsg) {
            bot.deleteMessage(chatId, waitMsg.message_id).catch(() => {
                // Xabar allaqachon o'chirilgan bo'lsa xatoni e'tiborsiz qoldirish
            });
        }
    }
};

// ==========================================
// TELEGRAM KOMANDALAR VA HODISALAR
// ==========================================

// /start komandasi
bot.onText(/^\/start$/, (msg) => {
    const chatId = msg.chat.id;
    const text = `Assalomu alaykum, ${msg.from.first_name}!\n\nMen sun'iy intellekt orqali rasm chizib beruvchi botman 🎨.\nMenga istalgan matnni yuboring va men uni rasmga aylantiraman.\n\nMisol uchun: /img Qizil ko'ylakli mushukcha`;
    bot.sendMessage(chatId, text);
});

// /help komandasi
bot.onText(/^\/help$/, (msg) => {
    const chatId = msg.chat.id;
    const text = "Menga shunchaki rasmda nima ko'rishni xohlayotganingizni yozib yuboring.\n\nYoki maxsus komandadan foydalaning:\n`/img <matn>` - Rasm yaratish";
    bot.sendMessage(chatId, text, { parse_mode: 'Markdown' });
});

// /img komandasi orqali rasm yaratish
bot.onText(/^\/img\s+(.+)$/, (msg, match) => {
    const prompt = match[1];
    handlePrompt(msg, prompt);
});

// Oddiy matnlarni qabul qilish
bot.on('message', (msg) => {
    // Agar xabar matn bo'lmasa yoki komanda bo'lsa ( / bilan boshlansa ) e'tibor bermaslik
    if (!msg.text || msg.text.startsWith('/')) return;
    handlePrompt(msg, msg.text);
});

// ==========================================
// XATOLARNI USHLASH (CRASH OLDINI OLISH)
// ==========================================

// Polling xatoliklari (IPv6, Network timeout va h.k.)
bot.on('polling_error', (error) => {
    console.error(`[Polling Error] ${error.code}:`, error.message);
});

// Kutilmagan va ishlov berilmagan xatolar
process.on('uncaughtException', (error) => {
    console.error('[Uncaught Exception] Dastur qulamadi, lekin muhim xato yuz berdi:', error);
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('[Unhandled Rejection] Promise xatosi:', reason);
});

console.log("Bot muvaffaqiyatli ishga tushdi va xabarlarni kutmoqda...");