import time
import json
import random
import paho.mqtt.client as mqtt

BROKER = "localhost"
PORT = 1883
CLIENT_ID = "Atleta_ESP32_01"

def on_connect(client, userdata, flags, rc):
    if rc == 0:
        pass

client = mqtt.Client(client_id=CLIENT_ID)
client.on_connect = on_connect

lwt_payload = json.dumps({"status": "OFFLINE", "motivo": "Perda de sinal ou bateria"})
client.will_set("pulseinsync/atleta1/estado", payload=lwt_payload, qos=1, retain=True)

client.connect(BROKER, PORT, 60)
client.loop_start()

try:
    contador = 0
    while True:
        timestamp_atual = int(time.time() * 1000)
        
        imu_data = {
            "sensor": "IMU",
            "timestamp": timestamp_atual,
            "ax": round(random.uniform(-1.0, 1.0), 2),
            "ay": round(random.uniform(9.0, 10.5), 2),
            "az": round(random.uniform(-0.5, 0.5), 2)
        }
        client.publish("pulseinsync/atleta1/imu", json.dumps(imu_data), qos=0)

        if contador % 50 == 0:
            ecg_data = {
                "sensor": "ECG",
                "timestamp": timestamp_atual,
                "bpm": random.randint(70, 140)
            }
            client.publish("pulseinsync/atleta1/ecg", json.dumps(ecg_data), qos=0)
            
            if contador == 150:
                alarme_data = {
                    "tipo": "QUEDA_CRITICA",
                    "timestamp": timestamp_atual,
                    "mensagem": "Impacto severo detetado no atleta!"
                }
                client.publish("pulseinsync/atleta1/alarmes", json.dumps(alarme_data), qos=1)

        contador += 1
        time.sleep(0.02)

except KeyboardInterrupt:
    client.loop_stop()
    client.disconnect()