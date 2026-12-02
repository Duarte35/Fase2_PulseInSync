import json
import os
import random
import time
import paho.mqtt.client as mqtt

BROKER = "localhost"
PORT = 1883
ATLETA_ID = os.getenv("ATLETA_ID", "atleta1")
CLIENT_ID = os.getenv("CLIENT_ID", f"Atleta_ESP32_{ATLETA_ID}")

LIMIAR_QUEDA_G = 12.0
LIMIAR_ARRITMIA_BPM = 130
PERIODO_IMU_S = 0.02
INTERVALO_ECG_S = 1.0
INTERVALO_ESTADO_S = 5.0
CICLOS_SIMULA_QUEDA = 1500
CICLOS_SIMULA_ARRITMIA = 600

client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=CLIENT_ID)

lwt_payload = json.dumps({
    "atleta": ATLETA_ID,
    "status": "OFFLINE",
    "motivo": "Perda de sinal ou bateria"
})
client.will_set(f"pulseinsync/{ATLETA_ID}/estado", payload=lwt_payload, qos=1, retain=True)

client.connect(BROKER, PORT, 60)
client.loop_start()

def publicar_estado(estado_str, motivo=None):
    payload = {
        "atleta": ATLETA_ID,
        "status": estado_str,
        "timestamp": int(time.time() * 1000)
    }
    if motivo:
        payload["motivo"] = motivo
    client.publish(f"pulseinsync/{ATLETA_ID}/estado", json.dumps(payload), qos=1, retain=True)

publicar_estado("ONLINE")

try:
    proximo_tick_imu = time.perf_counter()
    ultimo_envio_ecg = time.perf_counter() - INTERVALO_ECG_S
    ultimo_envio_estado = time.perf_counter()
    ciclo = 0

    while True:
        agora_perf = time.perf_counter()
        if agora_perf < proximo_tick_imu:
            time.sleep(proximo_tick_imu - agora_perf)
            continue

        proximo_tick_imu += PERIODO_IMU_S
        ts_ms = int(time.time() * 1000)
        ciclo += 1

        if agora_perf - ultimo_envio_estado >= INTERVALO_ESTADO_S:
            ultimo_envio_estado = agora_perf
            publicar_estado("ONLINE")

        ax = round(random.uniform(-1.5, 1.5), 2)
        ay = round(random.uniform(9.0, 10.6), 2)
        az = round(random.uniform(-1.0, 1.0), 2)

        if ciclo % CICLOS_SIMULA_QUEDA == 0:
            ay = round(random.uniform(13.5, 16.5), 2)

        imu_payload = {
            "sensor": "IMU",
            "atleta": ATLETA_ID,
            "timestamp": ts_ms,
            "ax": ax,
            "ay": ay,
            "az": az,
            "deadline_ms": 20
        }
        client.publish(f"pulseinsync/{ATLETA_ID}/imu", json.dumps(imu_payload), qos=0)

        if abs(ay) >= LIMIAR_QUEDA_G:
            queda_payload = {
                "tipo": "QUEDA",
                "atleta": ATLETA_ID,
                "timestamp": ts_ms,
                "ay": ay,
                "deadline_ms": 100,
                "mensagem": f"Impacto severo detetado ({ay} G)"
            }
            client.publish(f"pulseinsync/{ATLETA_ID}/alarmes/queda", json.dumps(queda_payload), qos=1)

        if time.perf_counter() - ultimo_envio_ecg >= INTERVALO_ECG_S:
            ultimo_envio_ecg = time.perf_counter()
            bpm = random.randint(68, 115)
            if ciclo % CICLOS_SIMULA_ARRITMIA == 0:
                bpm = random.randint(135, 165)

            ecg_payload = {
                "sensor": "ECG",
                "atleta": ATLETA_ID,
                "timestamp": ts_ms,
                "bpm": bpm,
                "deadline_ms": 500
            }
            client.publish(f"pulseinsync/{ATLETA_ID}/ecg", json.dumps(ecg_payload), qos=0)

            if bpm >= LIMIAR_ARRITMIA_BPM:
                arritmia_payload = {
                    "tipo": "ARRITMIA",
                    "atleta": ATLETA_ID,
                    "timestamp": ts_ms,
                    "bpm": bpm,
                    "deadline_ms": 200,
                    "mensagem": f"Frequencia cardiaca elevada ({bpm} BPM)"
                }
                client.publish(f"pulseinsync/{ATLETA_ID}/alarmes/arritmia", json.dumps(arritmia_payload), qos=1)

except KeyboardInterrupt:
    publicar_estado("OFFLINE", "Encerramento manual")
    client.loop_stop()
    client.disconnect()