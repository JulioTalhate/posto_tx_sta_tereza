const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// SENHA DE SEGURANÇA PARA ACIONAR RELÉS (Mude para o seu PIN secreto)
const PIN_SECRETO = "8605";

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

wss.on('connection', (ws) => {
  console.log('Nova conexão estabelecida!');

  ws.on('message', (data, isBinary) => {
    // 1. Se for ÁUDIO (dados binários), repassa direto para os navegadores
    if (isBinary) {
      wss.clients.forEach((client) => {
        if (client !== ws && client.readyState === WebSocket.OPEN) {
          client.send(data, { binary: true });
        }
      });
      return;
    }

    // 2. Se for TEXTO (JSON de telemetria ou comando)
    const msgText = data.toString();
    try {
      const msg = JSON.parse(msgText);

      // Se for um comando vindo do navegador, exige a senha correta
      if (msg.tipo === "comando") {
        if (msg.pin !== PIN_SECRETO) {
          ws.send(JSON.stringify({ tipo: "erro", texto: "PIN incorreto! Comando bloqueado." }));
          return;
        }
      }

      // Repassa telemetria (do ESP32 para navegador) ou comando autorizado (do navegador para ESP32)
      wss.clients.forEach((client) => {
        if (client !== ws && client.readyState === WebSocket.OPEN) {
          client.send(msgText);
        }
      });
    } catch (e) {
      console.log("Mensagem inválida recebida");
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Servidor rodando na porta ${PORT}`));

