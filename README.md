# PulseInSync — Fase II

Sistema distribuído em tempo real baseado em **MQTT** para monitorização desportiva multi-atleta, desenvolvido no âmbito do **Mestrado em Informática** (Universidade da Maia).

## Estrutura do Repositório

- `sensor.py` — Emulador de nó sensor por atleta (IMU a 50 Hz, ECG a 1 Hz, deteção de eventos críticos de queda e arritmia, publicação periódica de estado `ONLINE`/`OFFLINE` e configuração de *Last Will and Testament* com *keepalive* de 60 s).
- `teste.py` — Script de testes experimentais de desempenho e requisitos temporais.
- `resultados_testes.csv` — Registo das medições de latência, *jitter* e cumprimento de *deadlines* (`Condicao_1_Sem_Carga` e `Condicao_2_Com_Carga`).
- `frontend/` — Aplicação *web* em React com ligação via *WebSocket* ao *broker* MQTT, visualização de telemetria, registo de *logs* e isolamento de estado por atleta.
- `Fase_2.pdf` — Relatório final da Fase II.

## Arquitetura e Tópicos MQTT

O *broker* **Eclipse Mosquitto** corre localmente em `localhost`:
- **TCP:** porta `1883` (emuladores `sensor.py` e `teste.py`).
- **WebSockets:** porta `9003` (interface *web* em `frontend/`).

Tópicos por atleta (`pulseinsync/<atleta>/...`):
- `pulseinsync/<atleta>/imu` (`QoS 0`, *deadline* 20 ms)
- `pulseinsync/<atleta>/ecg` (`QoS 0`, *deadline* 500 ms)
- `pulseinsync/<atleta>/alarmes/queda` (`QoS 1`, *deadline* 100 ms)
- `pulseinsync/<atleta>/alarmes/arritmia` (`QoS 1`, *deadline* 200 ms)
- `pulseinsync/<atleta>/estado` (`QoS 1`, `retain=True`, estado e LWT)

## Como Executar

1. **Broker Mosquitto:** iniciar o serviço/instância local configurado com *listeners* nas portas `1883` (MQTT) e `9003` (WebSockets).
2. **Emuladores de atletas:**
   ```bash
   python sensor.py
