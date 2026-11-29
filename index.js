const {
    default: makeWASocket,
    useMultiFileAuthState,
    DisconnectReason
} = require('@whiskeysockets/baileys');
const pino = require('pino');
const qrcode = require('qrcode-terminal');

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState('auth_info_baileys');

    const sock = makeWASocket({
        logger: pino({ level: 'silent' }),
        printQRInTerminal: true,
        auth: state
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect, qr } = update;
        if (qr) {
            console.log('Scan QR Code ini di WhatsApp Bot:');
            qrcode.generate(qr, { small: true });
        }
        if (connection === 'close') {
            const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
            if (shouldReconnect) startBot();
        } else if (connection === 'open') {
            console.log('Tanz-bot berhasil terhubung!');
        }
    });

    sock.ev.on('messages.upsert', async ({ messages }) => {
        const msg = messages[0];
        if (!msg.message || msg.key.fromMe) return;

        const remoteJid = msg.key.remoteJid;
        const text = msg.message.conversation || msg.message.extendedTextMessage?.text || '';
        const command = text.trim().toLowerCase();

        // Perintah Menu Utama
        if (command === '/menu') {
            const menuText = `*🤖 TANZ-BOT LAYANAN*\n\n` +
                `Daftar perintah yang tersedia:\n` +
                `1. */buat* - Formulir pendaftaran ID / anggota\n` +
                `2. */ijazah* - Format pengajuan sertifikat / ijazah\n` +
                `3. */info* - Status bot`;
            await sock.sendMessage(remoteJid, { text: menuText }, { quoted: msg });
        }

        // Perintah Formulir Pendaftaran
        else if (command === '/buat') {
            const formText = `*📋 FORMULIR PENDAFTARAN*\n\n` +
                `Silakan salin dan isi data berikut:\n` +
                `• Nama Lengkap:\n` +
                `• USN Roblox:\n` +
                `• Divisi / Kesatuan:\n` +
                `• Tanggal Daftar:`;
            await sock.sendMessage(remoteJid, { text: formText }, { quoted: msg });
        }

        // Perintah Pengajuan Ijazah / Sertifikat
        else if (command === '/ijazah') {
            const ijazahText = `*📜 PENGAJUAN IJAZAH / SERTIFIKAT*\n\n` +
                `Silakan kirim data berikut:\n` +
                `• Nama Peserta:\n` +
                `• Nomor Registrasi:\n` +
                `• Jenis Sertifikat:`;
            await sock.sendMessage(remoteJid, { text: ijazahText }, { quoted: msg });
        }

        // Cek Status Bot
        else if (command === '/info') {
            await sock.sendMessage(remoteJid, { text: '✅ Tanz-bot aktif dan siap melayani.' }, { quoted: msg });
        }
    });
}

startBot();
