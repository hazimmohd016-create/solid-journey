import express from "express";
import fetch from "node-fetch";

const app = express();
app.use(express.json());

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;

// Endpoint semak teks
app.post("/api/check", async (req, res) => {
  const { text } = req.body;

  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${OPENAI_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      messages: [
        {
          role: "system",
          content: `Anda ialah pemeriksa tatabahasa Bahasa Melayu.
Tugas anda:
1. Betulkan ejaan, kosa kata, dan tatabahasa menurut piawaian Dewan Bahasa dan Pustaka (DBP).
2. Elakkan penggunaan bahasa rojak atau singkatan SMS.
3. Kekalkan maksud asal ayat.
4. Jika ada ayat pasif, cadangkan versi aktif yang lebih sesuai.
5. Senaraikan cadangan dalam format JSON: { "corrected": "...", "changes": ["..."] }`
        },
        { role: "user", content: text }
      ]
    })
  });

  const data = await response.json();
  res.json(data.choices[0].message);
});

app.listen(3000, () => console.log("Server berjalan di http://localhost:3000"));
