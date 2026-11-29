const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} = require("@whiskeysockets/baileys");
const pino = require("pino");
const fs = require("fs");

const NOMOR_BOT = "6285703505966";
const USE_PAIRING_CODE = true;

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState("./auth_session");
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    logger: pino({ level: "silent" }),
    printQRInTerminal: !USE_PAIRING_CODE,
    auth: state,
    browser: ["Ubuntu", "Chrome", "20.0.04"]
  });

  if (USE_PAIRING_CODE && !sock.authState.creds.registered) {
    setTimeout(async () => {
      try {
        const phoneNumber = NOMOR_BOT.replace(/[^0-9]/g, "");
        const code = await sock.requestPairingCode(phoneNumber);
        console.log("\n==================================");
        console.log("PAIRING CODE UNTUK:", phoneNumber);
        console.log("KODE:", code?.match(/.{1,4}/g)?.join("-") || code);
        console.log("==================================\n");
      } catch (err) {
        console.error("Gagal ambil pairing code:", err);
      }
    }, 3000);
  }

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", (update) => {
    const { connection, lastDisconnect } = update;
    if (connection === "close") {
      const shouldReconnect =
        lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
      console.log("Koneksi terputus. Reconnect:", shouldReconnect);
      if (shouldReconnect) startBot();
    } else if (connection === "open") {
      console.log("Bot M tanzz berhasil terhubung ke WhatsApp!");
    }
  });

  sock.ev.on("messages.upsert", async ({ messages }) => {
    const msg = messages[0];
    if (!msg.message || msg.key.fromMe) return;

    const from = msg.key.remoteJid;
    const text = (
      msg.message.conversation ||
      msg.message.extendedTextMessage?.text ||
      ""
    ).trim();
    const cmd = text.toLowerCase();

    if (cmd === "ping") {
      await sock.sendMessage(from, { text: "Pong! Bot M tanzz aktif." });
    } else if (cmd === "menu") {
      await sock.sendMessage(from, {
        text:
          "*MENU BOT M TANZZ*\n" +
          "• ping — Cek status bot\n" +
          "• menu — Daftar perintah\n" +
          "• kirimfoto — Kirim file gambar lokal (./gambar.png)"
      });
    } else if (cmd === "kirimfoto") {
      const imgPath = "./gambar.png";
      if (fs.existsSync(imgPath)) {
        await sock.sendMessage(from, {
          image: fs.readFileSync(imgPath),
          caption: "Hasil gambar dari M tanzz."
        });
      } else {
        await sock.sendMessage(from, {
          text: "File ./gambar.png belum ada di folder bot."
        });
      }
    }
  });
}

startBot();
