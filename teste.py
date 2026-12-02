import json
import time
import paho.mqtt.client as mqtt

client = mqtt.Client(client_id="test_publisher")
client.connect("localhost", 1883, 60)

print("A enviar dados de teste para o Mosquitto...")

# Simular envio de um batimento de 135 BPM
payload_ecg = json.dumps({"bpm": 135})
client.publish("pulseinsync/atleta1/ecg", payload_ecg)
print("ECG enviado: 135 BPM")

# Simular envio de um vetor de aceleração IMU
payload_imu = json.dumps({"ay": 14.2})
client.publish("pulseinsync/atleta1/imu", payload_imu)
print("IMU enviado: 14.2 G")

# Simular um alerta crítico de queda (com timestamp atual)
payload_alarme = json.dumps({
    "mensagem": "Queda brusca detetada no teste manual!",
    "timestamp": int(time.time() * 1000)
})
client.publish("pulseinsync/atleta1/alarmes", payload_alarme)
print("Alerta enviado com sucesso!")

client.disconnect()