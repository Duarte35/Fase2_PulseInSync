import csv
import json
import math
import statistics
import time
import paho.mqtt.client as mqtt

BROKER = "localhost"
PORT = 1883
TOPICO_BASE = "pulseinsync/atleta1"

DEADLINES = {
    "imu": 20.0,
    "ecg": 500.0,
    "queda": 100.0,
    "arritmia": 200.0,
}

registos = []

def on_message(client, userdata, msg):
    t_chegada_ms = int(time.time() * 1000)
    try:
        dados = json.loads(msg.payload.decode("utf-8"))
    except Exception:
        return

    ts_envio = dados.get("timestamp")
    if ts_envio is None:
        return

    latencia = max(0.0, float(t_chegada_ms - ts_envio))
    if msg.topic.endswith("/imu"):
        fluxo = "imu"
    elif msg.topic.endswith("/ecg"):
        fluxo = "ecg"
    elif msg.topic.endswith("/alarmes/queda"):
        fluxo = "queda"
    elif msg.topic.endswith("/alarmes/arritmia"):
        fluxo = "arritmia"
    else:
        fluxo = "outro"

    deadline = DEADLINES.get(fluxo)
    cumpre_deadline = (latencia <= deadline) if deadline is not None else None

    registos.append({
        "fluxo": fluxo,
        "qos": msg.qos,
        "latencia_ms": latencia,
        "deadline_ms": deadline,
        "cumpre_deadline": cumpre_deadline,
    })

def resumir_metricas(nome_condicao, dados_condicao):
    print(f"\n=== Condicao: {nome_condicao} ===")
    linhas_csv = []
    por_fluxo = {}
    for r in dados_condicao:
        por_fluxo.setdefault(r["fluxo"], []).append(r)

    for fluxo, itens in sorted(por_fluxo.items()):
        lats = [x["latencia_ms"] for x in itens]
        if not lats:
            continue
        media = statistics.mean(lats)
        maxima = max(lats)
        jitter = (
            statistics.mean(abs(lats[i] - lats[i - 1]) for i in range(1, len(lats)))
            if len(lats) > 1
            else 0.0
        )
        validos = [x["cumpre_deadline"] for x in itens if x["cumpre_deadline"] is not None]
        taxa_ok = (sum(1 for v in validos if v) / len(validos) * 100.0) if validos else 100.0

        print(
            f"{fluxo:10s} | n={len(lats):3d} | lat_med={media:6.2f} ms | "
            f"lat_max={maxima:6.2f} ms | jitter={jitter:6.2f} ms | deadlines={taxa_ok:6.2f}%"
        )
        linhas_csv.append({
            "condicao": nome_condicao,
            "fluxo": fluxo,
            "amostras": len(lats),
            "latencia_media_ms": round(media, 3),
            "latencia_max_ms": round(maxima, 3),
            "jitter_ms": round(jitter, 3),
            "cumprimento_deadline_pct": round(taxa_ok, 2),
        })
    return linhas_csv

def correr_cenario(nome_condicao, num_eventos=30, pausa_s=0.05, carga_extra=False):
    registos.clear()
    sub = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f"bench_sub_{int(time.time())}")
    pub = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f"bench_pub_{int(time.time())}")
    sub.on_message = on_message

    sub.connect(BROKER, PORT, 60)
    sub.subscribe(f"{TOPICO_BASE}/#", qos=1)
    sub.loop_start()

    pub.connect(BROKER, PORT, 60)
    pub.loop_start()
    time.sleep(0.3)

    for i in range(num_eventos):
        ts = int(time.time() * 1000)
        pub.publish(f"{TOPICO_BASE}/imu", json.dumps({"timestamp": ts, "ay": 9.8}), qos=0)

        if i % 5 == 0:
            pub.publish(f"{TOPICO_BASE}/alarmes/queda", json.dumps({"timestamp": ts, "ay": 15.0}), qos=1)
        if i % 6 == 0:
            pub.publish(f"{TOPICO_BASE}/alarmes/arritmia", json.dumps({"timestamp": ts, "bpm": 148}), qos=1)
        if i % 10 == 0:
            pub.publish(f"{TOPICO_BASE}/ecg", json.dumps({"timestamp": ts, "bpm": 82}), qos=0)

        if carga_extra:
            for k in range(25):
                _ = math.sqrt(k + 1) * 1.2345
                pub.publish(f"{TOPICO_BASE}/carga/{k % 5}", json.dumps({"timestamp": ts, "seq": i, "k": k}), qos=0)

        time.sleep(pausa_s)

    time.sleep(0.5)
    pub.loop_stop()
    pub.disconnect()
    sub.loop_stop()
    sub.disconnect()

    return resumir_metricas(nome_condicao, list(registos))

if __name__ == "__main__":
    c1 = correr_cenario("Condicao_1_Sem_Carga", num_eventos=40, pausa_s=0.04, carga_extra=False)
    c2 = correr_cenario("Condicao_2_Com_Carga", num_eventos=40, pausa_s=0.04, carga_extra=True)

    todos = c1 + c2
    if todos:
        with open("resultados_testes.csv", "w", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, fieldnames=list(todos[0].keys()))
            writer.writeheader()
            writer.writerows(todos)
        print("\nGuardado em resultados_testes.csv")