const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} = require("@whiskeysockets/baileys");
const pino = require("pino");
const fs = require("fs");
const http = require("http");

const NOMOR_BOT = "6285703505966";
const USE_PAIRING_CODE = true;
const PORT = process.env.PORT || 3000;
const API_KEY = process.env.BOT_API_KEY || "mtanzz-secret-key";
const DEFAULT_TARGET = process.env.DEFAULT_TARGET || "";

let sockInstance = null;
let isConnected = false;
let isStarting = false;
let pairingRequested = false;

let welcomeEnabled = true;
let goodbyeEnabled = true;

// Penyimpanan sementara data e-KTP & ijazah (bisa diisi otomatis dari web atau command chat)
const dokumenStore = {
  ktp: new Map(),
  ijazah: new Map()
};

function formatJid(target) {
  const raw = String(target || "").trim();
  if (!raw) return "";
  if (raw.includes("@")) return raw;
  return `${raw.replace(/[^0-9]/g, "")}@s.whatsapp.net`;
}

function formatKtpText(data) {
  const nama = data.nama || data.name || "-";
  const wilayah = data.wilayah || data.daerah || data.instansi || "Republik Roleplay Indonesia";

  return (
    "*E-KTP RESMI — REPUBLIK ROLEPLAY INDONESIA*\n" +
    `• *Nama:* ${nama}\n` +
    `• *Wilayah:* ${wilayah}\n\n` +
    "_Sistem Data Kependudukan M tanzz_"
  );
}

function formatIjazahText(data) {
  const nama = data.nama || data.name || "-";
  const nomorSeri = data.nomorSeri || data.nomor_seri || data.noIjazah || "-";
  const lembaga = data.lembaga || data.akademi || data.sekolah || "Republik Roleplay Indonesia";
  const predikat = data.predikat || data.keterangan || "Terdaftar";

  return (
    "*IJAZAH RESMI — REPUBLIK ROLEPLAY INDONESIA*\n" +
    `• *Nama:* ${nama}\n` +
    `• *No. Seri:* ${nomorSeri}\n` +
    `• *Lembaga:* ${lembaga}\n` +
    `• *Keterangan:* ${predikat}\n\n` +
    "_Sistem Arsip Ijazah M tanzz_"
  );
}

function buildDocumentMessage(data) {
  const jenis = String(data.jenis || data.type || data.dokumen || "").toLowerCase();

  if (jenis.includes("ktp")) {
    const ktpData = {
      nama: data.nama || data.name || "-",
      wilayah: data.wilayah || data.daerah || data.instansi || "Republik Roleplay Indonesia"
    };
    if (ktpData.nama !== "-") {
      dokumenStore.ktp.set(String(ktpData.nama).toLowerCase(), ktpData);
    }
    return formatKtpText(ktpData);
  }

  if (jenis.includes("ijazah")) {
    const ijazahData = {
      nama: data.nama || data.name || "-",
      nomorSeri: data.nomorSeri || data.nomor_seri || data.noIjazah || "-",
      lembaga: data.lembaga || data.akademi || data.sekolah || "Republik Roleplay Indonesia",
      predikat: data.predikat || data.keterangan || "Terdaftar"
    };
    if (ijazahData.nomorSeri !== "-") {
      dokumenStore.ijazah.set(String(ijazahData.nomorSeri).toLowerCase(), ijazahData);
    }
    if (ijazahData.nama !== "-") {
      dokumenStore.ijazah.set(String(ijazahData.nama).toLowerCase(), ijazahData);
    }
    return formatIjazahText(ijazahData);
  }

  const judul = data.judul || data.title || "INFORMASI RESMI";
  const isi = data.isi || data.pesan || data.text || data.ringkasan || "";
  return `*${judul} — REPUBLIK ROLEPLAY INDONESIA*\n\n${isi}\n\n_Otomatis dikirim oleh M tanzz_`;
}

function startWebServer() {
  const server = http.createServer(async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-api-key");

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      return res.end();
    }

    if (req.method === "GET" && req.url === "/status") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(
        JSON.stringify({
          bot: "M tanzz",
          online: isConnected,
          welcomeEnabled,
          goodbyeEnabled
        })
      );
    }

    if (
      req.method === "POST" &&
      (req.url === "/kirim-dokumen" ||
        req.url === "/kirim-berita" ||
        req.url === "/kirim-pesan" ||
        req.url === "/webhook")
    ) {
      const key = req.headers["x-api-key"];
      if (API_KEY && key !== API_KEY) {
        res.writeHead(401, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ ok: false, error: "Unauthorized" }));
      }

      let body = "";
      req.on("data", (chunk) => {
        body += chunk.toString();
      });

      req.on("end", async () => {
        try {
          const data = JSON.parse(body || "{}");
          const target = data.target || data.jid || data.nomor || data.wa || DEFAULT_TARGET;

          if (!sockInstance || !isConnected) {
            res.writeHead(503, { "Content-Type": "application/json" });
            return res.end(JSON.stringify({ ok: false, error: "Bot belum terhubung ke WA" }));
          }

          const jid = formatJid(target);
          const messageText = buildDocumentMessage(data);

          if (!jid || !messageText.trim()) {
            res.writeHead(400, { "Content-Type": "application/json" });
            return res.end(
              JSON.stringify({ ok: false, error: "Target atau data dokumen/pesan belum lengkap" })
            );
          }

          if (data.gambarBase64) {
            const base64Clean = String(data.gambarBase64).replace(/^data:image\/\w+;base64,/, "");
            const imgBuffer = Buffer.from(base64Clean, "base64");
            await sockInstance.sendMessage(jid, {
              image: imgBuffer,
              caption: messageText
            });
          } else {
            await sockInstance.sendMessage(jid, { text: messageText });
          }

          res.writeHead(200, { "Content-Type": "application/json" });
          return res.end(JSON.stringify({ ok: true, target: jid }));
        } catch (err) {
          res.writeHead(500, { "Content-Type": "application/json" });
          return res.end(JSON.stringify({ ok: false, error: err.message }));
        }
      });
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: false, error: "Not found" }));
  });

  server.listen(PORT, () => {
    console.log(`Server web/API M tanzz berjalan di port ${PORT}`);
  });
}

async function startBot() {
  if (isStarting) return;
  isStarting = true;

  try {
    const { state, saveCreds } = await useMultiFileAuthState("./auth_session");
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
      version,
      logger: pino({ level: "silent" }),
      printQRInTerminal: !USE_PAIRING_CODE,
      auth: state,
      browser: ["Ubuntu", "Chrome", "20.0.04"],
      connectTimeoutMs: 60000,
      defaultQueryTimeoutMs: 60000
    });

    sockInstance = sock;
    sock.ev.on("creds.update", saveCreds);

    sock.ev.on("connection.update", async (update) => {
      const { connection, lastDisconnect } = update;

      if (
        USE_PAIRING_CODE &&
        !sock.authState.creds.registered &&
        !pairingRequested &&
        (connection === "connecting" || !connection)
      ) {
        pairingRequested = true;
        setTimeout(async () => {
          try {
            const phoneNumber = NOMOR_BOT.replace(/[^0-9]/g, "");
            const code = await sock.requestPairingCode(phoneNumber);
            console.log("\n==================================");
            console.log("PAIRING CODE UNTUK:", phoneNumber);
            console.log("KODE:", code?.match(/.{1,4}/g)?.join("-") || code);
            console.log("==================================\n");
          } catch (err) {
            pairingRequested = false;
            console.error("Gagal ambil pairing code:", err);
          }
        }, 4000);
      }

      if (connection === "close") {
        isConnected = false;
        isStarting = false;
        pairingRequested = false;

        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
        console.log(
          `Koneksi terputus (code: ${statusCode ?? "unknown"}). Reconnect: ${shouldReconnect}`
        );

        if (shouldReconnect) {
          setTimeout(() => {
            startBot();
          }, 4000);
        }
      } else if (connection === "open") {
        isConnected = true;
        isStarting = false;
        pairingRequested = false;
        console.log("Bot M tanzz berhasil terhubung ke WhatsApp!");
      }
    });

    // Otomatis kirim welcome saat masuk grup dan goodbye saat keluar grup
    sock.ev.on("group-participants.update", async ({ id, participants, action }) => {
      try {
        if (!participants || participants.length === 0) return;

        for (const member of participants) {
          const jid = typeof member === "string" ? member : member.id;
          const tag = `@${jid.split("@")[0]}`;

          if (action === "add" && welcomeEnabled) {
            await sock.sendMessage(id, {
              text: `Selamat datang ${tag} di Republik Roleplay Indonesia! Semoga betah di grup ya.`,
              mentions: [jid]
            });
          } else if (action === "remove" && goodbyeEnabled) {
            await sock.sendMessage(id, {
              text: `Selamat jalan ${tag}, semoga sukses selalu!`,
              mentions: [jid]
            });
          }
        }
      } catch (err) {
        console.error("Error otomatis welcome/goodbye:", err);
      }
    });

    sock.ev.on("messages.upsert", async ({ messages }) => {
      const msg = messages[0];
      if (!msg?.message || msg.key.fromMe) return;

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
            "• ktp <Nama atau Nama | Wilayah> — Cek / buat e-KTP\n" +
            "• ijazah <NoSeri/Nama atau Nama|NoSeri|Lembaga|Keterangan> — Cek / buat ijazah\n" +
            "• kirimfoto — Kirim file gambar lokal (./gambar.png)\n" +
            "• welcome on / off — Atur pesan selamat datang otomatis\n" +
            "• goodbye on / off — Atur pesan perpisahan otomatis"
        });
      } else if (cmd === "ktp" || cmd.startsWith("ktp ")) {
        const arg = text.slice(3).trim();
        if (!arg) {
          await sock.sendMessage(from, {
            text:
              "*FORMAT COMMAND KTP*\n" +
              "• Cek data: `ktp Nama Warga`\n" +
              "• Simpan/cetak: `ktp Nama Warga | Wilayah`"
          });
          return;
        }

        if (arg.includes("|")) {
          const [nama, wilayah] = arg.split("|").map((v) => v.trim());
          const ktpData = {
            nama: nama || "-",
            wilayah: wilayah || "Republik Roleplay Indonesia"
          };
          if (ktpData.nama !== "-") {
            dokumenStore.ktp.set(ktpData.nama.toLowerCase(), ktpData);
          }
          await sock.sendMessage(from, { text: formatKtpText(ktpData) });
        } else {
          const found = dokumenStore.ktp.get(arg.toLowerCase());
          if (found) {
            await sock.sendMessage(from, { text: formatKtpText(found) });
          } else {
            await sock.sendMessage(from, {
              text:
                `Data e-KTP untuk *"${arg}"* belum ditemukan.\n` +
                "Kirim pakai format: `ktp Nama | Wilayah` atau kirim otomatis dari web."
            });
          }
        }
      } else if (cmd === "ijazah" || cmd.startsWith("ijazah ")) {
        const arg = text.slice(6).trim();
        if (!arg) {
          await sock.sendMessage(from, {
            text:
              "*FORMAT COMMAND IJAZAH*\n" +
              "• Cek data: `ijazah IJZ-001` atau `ijazah Nama Warga`\n" +
              "• Simpan/cetak: `ijazah Nama Warga | IJZ-001 | Lembaga | Keterangan`"
          });
          return;
        }

        if (arg.includes("|")) {
          const [nama, nomorSeri, lembaga, predikat] = arg.split("|").map((v) => v.trim());
          const ijazahData = {
            nama: nama || "-",
            nomorSeri: nomorSeri || "-",
            lembaga: lembaga || "Republik Roleplay Indonesia",
            predikat: predikat || "Terdaftar"
          };
          if (ijazahData.nomorSeri !== "-") {
            dokumenStore.ijazah.set(ijazahData.nomorSeri.toLowerCase(), ijazahData);
          }
          if (ijazahData.nama !== "-") {
            dokumenStore.ijazah.set(ijazahData.nama.toLowerCase(), ijazahData);
          }
          await sock.sendMessage(from, { text: formatIjazahText(ijazahData) });
        } else {
          const found = dokumenStore.ijazah.get(arg.toLowerCase());
          if (found) {
            await sock.sendMessage(from, { text: formatIjazahText(found) });
          } else {
            await sock.sendMessage(from, {
              text:
                `Data ijazah untuk *"${arg}"* belum ditemukan.\n` +
                "Kirim pakai format: `ijazah Nama | No. Seri | Lembaga | Keterangan` atau kirim otomatis dari web."
            });
          }
        }
      } else if (cmd === "welcome on") {
        welcomeEnabled = true;
        await sock.sendMessage(from, { text: "Fitur *welcome* otomatis diaktifkan." });
      } else if (cmd === "welcome off") {
        welcomeEnabled = false;
        await sock.sendMessage(from, { text: "Fitur *welcome* otomatis dimatikan." });
      } else if (cmd === "goodbye on") {
        goodbyeEnabled = true;
        await sock.sendMessage(from, { text: "Fitur *goodbye* otomatis diaktifkan." });
      } else if (cmd === "goodbye off") {
        goodbyeEnabled = false;
        await sock.sendMessage(from, { text: "Fitur *goodbye* otomatis dimatikan." });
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
  } catch (err) {
    isConnected = false;
    isStarting = false;
    console.error("Error saat menjalankan bot:", err);
    setTimeout(() => {
      startBot();
    }, 5000);
  }
}

startWebServer();
startBot();
