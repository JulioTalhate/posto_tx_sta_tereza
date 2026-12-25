const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const PIN_SECRETO = "8605";

// Guarda o estado atual de todos os postos que já se conectaram
const postos = {};

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html')); 
});
// Arquivos de atualização OTA dos postos
app.use('/firmware', express.static(path.join(__dirname, 'firmware')));
wss.on('connection', (ws) => {
  ws.tipoCliente = 'desconhecido';
  ws.postoId = null;
  ws.ouvindoPosto = null; // Qual posto este navegador está ouvindo no momento

  // Ao abrir o navegador, já envia a lista de postos conhecidos
  ws.send(JSON.stringify({ tipo: 'lista_postos', postos }));

  ws.on('message', (data, isBinary) => {
    // 1. ÁUDIO BINÁRIO (vem de um ESP32)
    if (isBinary) {
      if (!ws.postoId) return;
      // Envia o áudio APENAS para os navegadores que selecionaram ouvir este posto específico
      wss.clients.forEach((client) => {
        if (client.readyState === WebSocket.OPEN && client.ouvindoPosto === ws.postoId) {
          client.send(data, { binary: true });
        }
      });
      return;
    }

    // 2. MENSAGENS DE TEXTO (JSON)
    try {
      const msg = JSON.parse(data.toString());

      // A) Telemetria vinda de um ESP32
      if (msg.tipo === 'telemetria' && msg.posto) {
        ws.tipoCliente = 'esp32';
        ws.postoId = msg.posto;

        postos[msg.posto] = {
          ...msg,
          online: true,
          ultimoSinal: Date.now()
        };

        // Repassa a atualização para todos os navegadores abertos
        const pacote = JSON.stringify({ tipo: 'atualizacao_posto', dados: postos[msg.posto] });
        wss.clients.forEach((client) => {
          if (client.tipoCliente !== 'esp32' && client.readyState === WebSocket.OPEN) {
            client.send(pacote);
          }
        });
      }

      // B) Navegador pedindo para ouvir ou parar o áudio de um posto específico
      else if (msg.tipo === 'selecionar_audio') {
        ws.ouvindoPosto = msg.posto; // Pode ser o ID do posto ou null (para parar)
        atualizarFluxoAudioPostos();
      }

      // C) Comando de Relé vindo do navegador para um posto específico
      else if (msg.tipo === 'comando') {
        if (msg.pin !== PIN_SECRETO) {
          ws.send(JSON.stringify({ tipo: 'erro', texto: 'PIN incorreto! Comando bloqueado.' }));
          return;
        }
        // Envia o comando apenas para o ESP32 do posto escolhido
        wss.clients.forEach((client) => {
          if (client.tipoCliente === 'esp32' && client.postoId === msg.posto && client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify(msg));
          }
        });
      }
    } catch (e) {
      console.log('Erro ao processar JSON:', e.message);
    }
  });

  ws.on('close', () => {
    if (ws.tipoCliente === 'esp32' && ws.postoId && postos[ws.postoId]) {
      postos[ws.postoId].online = false;
      notificarStatusPosto(ws.postoId);
    } else {
      atualizarFluxoAudioPostos();
    }
  });
});

// Avisa cada ESP32 se alguém está ouvindo ele ou não (economiza banda nos postos!)
function atualizarFluxoAudioPostos() {
  const postosComOuvintes = new Set();
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN && client.ouvindoPosto) {
      postosComOuvintes.add(client.ouvindoPosto);
    }
  });

  wss.clients.forEach((client) => {
    if (client.tipoCliente === 'esp32' && client.readyState === WebSocket.OPEN) {
      const deveEnviar = postosComOuvintes.has(client.postoId);
      client.send(JSON.stringify({ tipo: 'controle_audio', enviar: deveEnviar }));
    }
  });
}

function notificarStatusPosto(postoId) {
  const pacote = JSON.stringify({ tipo: 'atualizacao_posto', dados: postos[postoId] });
  wss.clients.forEach((client) => {
    if (client.tipoCliente !== 'esp32' && client.readyState === WebSocket.OPEN) {
      client.send(pacote);
    }
  });
}

// Verifica a cada 3 segundos se algum posto parou de responder (queda de energia/internet)
setInterval(() => {
  const agora = Date.now();
  for (const id in postos) {
    if (postos[id].online && (agora - postos[id].ultimoSinal > 8000)) {
      postos[id].online = false;
      notificarStatusPosto(id);
    }
  }
}, 3000);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Central Multi-Postos rodando na porta ${PORT}`));

