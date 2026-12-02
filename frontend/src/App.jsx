import React, { useState, useEffect, useRef } from 'react';
import mqtt from 'mqtt';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler
} from 'chart.js';
import { Line } from 'react-chartjs-2';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler
);

const ATHLETES_META = {
  atleta1: {
    id: 'atleta1',
    code: 'Atleta #01',
    name: 'Duarte Ferreira',
    initials: 'DF',
    sport: 'Basquetebol (Atleta UMAIA)',
    device: 'ESP32-SensorKit #1',
    topicPattern: 'pulseinsync/atleta1/#',
    battery: '94%',
    signal: '-62 dBm',
  },
  atleta2: {
    id: 'atleta2',
    code: 'Atleta #02',
    name: 'João Silva',
    initials: 'JS',
    sport: 'Ciclismo de Estrada',
    device: 'ESP32-SensorKit #2',
    topicPattern: 'pulseinsync/atleta2/#',
    battery: '91%',
    signal: '-65 dBm',
  },
};

function createInitialChartData() {
  return {
    labels: Array(15).fill('').map((_, i) => `${i + 1}s`),
    datasets: [
      {
        label: 'ECG (BPM)',
        data: [72, 73, 75, 74, 78, 80, 82, 81, 79, 76, 75, 74, 76, 77, 75],
        borderColor: '#06b6d4',
        backgroundColor: (context) => {
          const ctx = context.chart.ctx;
          const gradient = ctx.createLinearGradient(0, 0, 0, 300);
          gradient.addColorStop(0, 'rgba(6, 182, 212, 0.35)');
          gradient.addColorStop(1, 'rgba(6, 182, 212, 0.0)');
          return gradient;
        },
        borderWidth: 2.5,
        tension: 0.35,
        yAxisID: 'y-bpm',
        fill: true,
        pointRadius: 2,
        pointHoverRadius: 5,
      },
      {
        label: 'IMU Eixo Y (g)',
        data: [9.8, 9.81, 9.79, 9.82, 9.81, 9.8, 9.83, 9.81, 9.79, 9.81, 9.82, 9.8, 9.81, 9.82, 9.81],
        borderColor: '#10b981',
        borderWidth: 1.5,
        tension: 0.2,
        yAxisID: 'y-imu',
        fill: false,
        pointRadius: 0,
      }
    ]
  };
}

function createInitialAthleteState(id) {
  return {
    id,
    status: 'A aguardar...',
    isOnline: false,
    bpm: 74,
    imuY: 9.81,
    packets: 0,
    latencySum: 0,
    latencyCount: 0,
    avgLatency: 0,
    alertData: null,
    chartData: createInitialChartData(),
    pendingBpm: null,
    pendingImu: null,
    pendingPackets: 0,
    pendingAvgLatency: null,
    pendingAlert: null,
  };
}

export default function App() {
  const [brokerConnected, setBrokerConnected] = useState(false);
  const [activeAthleteId, setActiveAthleteId] = useState('atleta1');
  const [logs, setLogs] = useState([]);
  const [activeTab, setActiveTab] = useState('telemetry');
  const [simRunning, setSimRunning] = useState(true);

  const [athletesUi, setAthletesUi] = useState(() => ({
    atleta1: createInitialAthleteState('atleta1'),
    atleta2: createInitialAthleteState('atleta2'),
  }));

  const athletesRef = useRef({
    atleta1: createInitialAthleteState('atleta1'),
    atleta2: createInitialAthleteState('atleta2'),
  });

  const activeAthleteIdRef = useRef(activeAthleteId);
  const simRunningRef = useRef(simRunning);
  const lastUiUpdateRef = useRef(0);
  const pendingLogsRef = useRef([]);

  useEffect(() => {
    activeAthleteIdRef.current = activeAthleteId;
  }, [activeAthleteId]);

  useEffect(() => {
    simRunningRef.current = simRunning;
  }, [simRunning]);

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    interaction: {
      mode: 'index',
      intersect: false,
    },
    scales: {
      x: {
        grid: { color: 'rgba(255, 255, 255, 0.03)' },
        ticks: { color: '#64748b', font: { size: 10, family: 'monospace' } }
      },
      'y-bpm': {
        type: 'linear',
        position: 'left',
        min: 40,
        max: 180,
        grid: { color: 'rgba(255, 255, 255, 0.04)' },
        ticks: { color: '#06b6d4', font: { size: 11, weight: 'bold' } },
        title: { display: true, text: 'BPM', color: '#06b6d4', font: { size: 10 } }
      },
      'y-imu': {
        type: 'linear',
        position: 'right',
        min: 0,
        max: 20,
        grid: { display: false },
        ticks: { color: '#10b981', font: { size: 11 } },
        title: { display: true, text: 'G-Force', color: '#10b981', font: { size: 10 } }
      }
    },
    plugins: {
      legend: {
        position: 'top',
        align: 'end',
        labels: { color: '#94a3b8', font: { size: 11, weight: '600' }, usePointStyle: true, boxWidth: 8 }
      },
      tooltip: {
        backgroundColor: '#0f172a',
        borderColor: '#334155',
        borderWidth: 1,
        titleColor: '#f8fafc',
        bodyColor: '#cbd5e1',
        padding: 10,
      }
    }
  };

  const pushLog = (msg, type = 'info') => {
    const time = new Date().toLocaleTimeString();
    pendingLogsRef.current.unshift({ id: Date.now() + Math.random(), time, msg, type });
    if (pendingLogsRef.current.length > 50) {
      pendingLogsRef.current.length = 50;
    }
  };

  const appendChartPoint = (prevChart, timeLabel, newBpm, newImu) => {
    const labels = [...prevChart.labels, timeLabel];
    const bpmData = [...prevChart.datasets[0].data];
    const imuData = [...prevChart.datasets[1].data];

    if (labels.length > 25) {
      labels.shift();
      bpmData.shift();
      imuData.shift();
    }

    if (newBpm !== null) {
      bpmData.push(newBpm);
      imuData.push(imuData.length > 0 ? imuData[imuData.length - 1] : 9.81);
    } else if (newImu !== null) {
      bpmData.push(bpmData.length > 0 ? bpmData[bpmData.length - 1] : 75);
      imuData.push(newImu);
    }

    return {
      labels,
      datasets: [
        { ...prevChart.datasets[0], data: bpmData },
        { ...prevChart.datasets[1], data: imuData }
      ]
    };
  };

  const flushUiUpdates = (force = false) => {
    const nowPerf = performance.now();
    if (!force && nowPerf - lastUiUpdateRef.current < 500) {
      return;
    }
    lastUiUpdateRef.current = nowPerf;

    const timeLabel = new Date().toLocaleTimeString();
    const nextMap = {};

    Object.keys(athletesRef.current).forEach((id) => {
      const refState = athletesRef.current[id];
      const shouldAppendChart = refState.pendingBpm !== null || refState.pendingImu !== null;
      const nextChartData = shouldAppendChart
        ? appendChartPoint(refState.chartData, timeLabel, refState.pendingBpm, refState.pendingImu)
        : refState.chartData;

      refState.chartData = nextChartData;

      if (refState.pendingBpm !== null) {
        refState.bpm = refState.pendingBpm;
        refState.pendingBpm = null;
      }
      if (refState.pendingImu !== null) {
        refState.imuY = refState.pendingImu;
        refState.pendingImu = null;
      }
      if (refState.pendingPackets > 0) {
        refState.pendingPackets = 0;
      }
      if (refState.pendingAvgLatency !== null) {
        refState.avgLatency = refState.pendingAvgLatency;
        refState.pendingAvgLatency = null;
      }
      if (refState.pendingAlert !== null) {
        refState.alertData = refState.pendingAlert;
        refState.pendingAlert = null;
      }

      nextMap[id] = {
        ...refState,
        chartData: nextChartData,
      };
    });

    setAthletesUi(nextMap);

    if (pendingLogsRef.current.length > 0) {
      const batch = [...pendingLogsRef.current];
      pendingLogsRef.current = [];
      setLogs(prev => [...batch, ...prev].slice(0, 50));
    }
  };

  useEffect(() => {
    pushLog("Sistema inicializado. A ligar ao Mosquitto WebSocket Broker (pulseinsync/+/+)...");
    flushUiUpdates(true);

    const client = mqtt.connect('ws://localhost:9003');

    client.on('connect', () => {
      setBrokerConnected(true);
      pushLog("Conexão WebSocket estabelecida com sucesso na porta 9003.");
      client.subscribe('pulseinsync/+/+');
      client.subscribe('pulseinsync/+/alarmes/+');
      flushUiUpdates(true);
    });

    client.on('offline', () => {
      setBrokerConnected(false);
      Object.keys(athletesRef.current).forEach((id) => {
        athletesRef.current[id].status = 'OFFLINE';
        athletesRef.current[id].isOnline = false;
      });
      pushLog("Ligação ao broker perdida.", 'warn');
      flushUiUpdates(true);
    });

    client.on('message', (topic, payload) => {
      if (!simRunningRef.current) return;
      try {
        const parts = topic.split('/');
        const athleteId = parts[1];
        if (!athleteId) return;

        if (!athletesRef.current[athleteId]) {
          athletesRef.current[athleteId] = createInitialAthleteState(athleteId);
        }

        const refState = athletesRef.current[athleteId];
        const data = JSON.parse(payload.toString());
        const now = Date.now();
        const tag = `[${athleteId}]`;

        refState.packets += 1;
        refState.pendingPackets += 1;

        if (topic.includes('estado')) {
          if (data.status === 'ONLINE') {
            refState.status = 'ONLINE';
            refState.isOnline = true;
            pushLog(`${tag} [ESTADO] Dispositivo ONLINE.`);
          } else if (data.status === 'OFFLINE') {
            refState.status = 'DISPOSITIVO DESCONECTADO';
            refState.isOnline = false;
            pushLog(`${tag} [LWT] Testemunho acionado: ${data.motivo || 'Offline'}`, 'warn');
          }
          flushUiUpdates(true);
          return;
        }

        if (typeof data.timestamp === 'number') {
          const sampleLatency = Math.max(0, now - data.timestamp);
          if (sampleLatency < 60000) {
            refState.latencySum += sampleLatency;
            refState.latencyCount += 1;
            refState.pendingAvgLatency = Math.round(refState.latencySum / refState.latencyCount);
          }
        }

        if (topic.includes('ecg')) {
          refState.pendingBpm = data.bpm;
          pushLog(`${tag} [ECG] Telemetria cardíaca: ${data.bpm} BPM`);
        }

        if (topic.includes('imu')) {
          refState.pendingImu = data.ay;
        }

        if (topic.includes('alarmes')) {
          const latency = typeof data.timestamp === 'number' ? Math.max(0, now - data.timestamp) : 0;
          refState.pendingAlert = {
            athleteId,
            athleteName: ATHLETES_META[athleteId]?.name || athleteId,
            message: data.mensagem,
            latency,
          };
          pushLog(`${tag} [ALERTA CRÍTICO] ${data.mensagem} | E2E: ${latency}ms`, 'alert');
          flushUiUpdates(true);
          return;
        }

        flushUiUpdates(false);
      } catch (e) {
        pushLog("Erro a processar payload MQTT", 'warn');
        flushUiUpdates(true);
      }
    });

    const intervalId = setInterval(() => {
      flushUiUpdates(false);
    }, 500);

    return () => {
      clearInterval(intervalId);
      client.end();
    };
  }, []);

  const handleDismissAlert = () => {
    if (athletesRef.current[activeAthleteId]) {
      athletesRef.current[activeAthleteId].alertData = null;
    }
    setAthletesUi(prev => ({
      ...prev,
      [activeAthleteId]: {
        ...prev[activeAthleteId],
        alertData: null,
      }
    }));
  };

  const handleSelectAthlete = (id) => {
    setActiveAthleteId(id);
    setActiveTab('telemetry');
  };

  const getHrZone = (val) => {
    if (typeof val !== 'number') return { name: 'Repouso', color: 'text-slate-400', bg: 'bg-slate-800' };
    if (val < 100) return { name: 'Zona 1 (Aquecimento)', color: 'text-emerald-400', bg: 'bg-emerald-950/60 border-emerald-800' };
    if (val < 130) return { name: 'Zona 2 (Aeróbica)', color: 'text-cyan-400', bg: 'bg-cyan-950/60 border-cyan-800' };
    if (val < 155) return { name: 'Zona 3 (Limiar)', color: 'text-amber-400', bg: 'bg-amber-950/60 border-amber-800' };
    return { name: 'Zona 4 (Máximo / Anaeróbico)', color: 'text-rose-400', bg: 'bg-rose-950/60 border-rose-800' };
  };

  const currentMeta = ATHLETES_META[activeAthleteId] || {
    id: activeAthleteId,
    code: activeAthleteId,
    name: activeAthleteId,
    initials: activeAthleteId.slice(0, 2).toUpperCase(),
    sport: 'Modalidade',
    device: 'ESP32-SensorKit',
    topicPattern: `pulseinsync/${activeAthleteId}/#`,
    battery: '90%',
    signal: '-64 dBm',
  };

  const currentState = athletesUi[activeAthleteId] || createInitialAthleteState(activeAthleteId);
  const totalPacketsAllAthletes = Object.values(athletesUi).reduce((acc, item) => acc + (item.packets || 0), 0);
  const hrZone = getHrZone(currentState.bpm);

  return (
    <div className="flex h-screen bg-[#05070f] text-slate-100 font-sans overflow-hidden">

      <aside className="w-64 bg-[#0a0e1a] border-r border-slate-800/80 flex flex-col justify-between p-4 shrink-0">
        <div className="space-y-6">
          <div className="flex items-center gap-3 px-2 pt-2">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center font-black text-white text-lg shadow-lg shadow-cyan-500/20">
              P
            </div>
            <div>
              <div className="font-extrabold text-base tracking-wider bg-gradient-to-r from-white to-slate-400 bg-clip-text text-transparent">
                PulseInSync
              </div>
              <div className="text-[10px] font-mono text-cyan-400 tracking-widest uppercase">
                v2.4 Enterprise IoT
              </div>
            </div>
          </div>

          <nav className="space-y-1.5">
            <button
              onClick={() => setActiveTab('telemetry')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition ${activeTab === 'telemetry' ? 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 shadow-md shadow-cyan-500/5' : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'}`}
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" /></svg>
              Telemetria & Live QoS
            </button>
            <button
              onClick={() => setActiveTab('athletes')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition ${activeTab === 'athletes' ? 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 shadow-md shadow-cyan-500/5' : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'}`}
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg>
              Atletas Monitorizados
            </button>
            <button
              onClick={() => setActiveTab('broker')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition ${activeTab === 'broker' ? 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 shadow-md shadow-cyan-500/5' : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'}`}
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2m-2-4h.01M17 16h.01" /></svg>
              Infraestrutura Mosquitto
            </button>
          </nav>
        </div>

        <div className="bg-[#0f1424] border border-slate-800 rounded-xl p-3 space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-slate-800 border border-cyan-500/40 flex items-center justify-center font-bold text-xs text-cyan-400">
              {currentMeta.initials}
            </div>
            <div className="overflow-hidden">
              <div className="text-xs font-bold text-slate-200 truncate">{currentMeta.name}</div>
              <div className="text-[10px] text-slate-400 truncate">{currentMeta.code} • {currentState.isOnline ? 'Ativo' : currentState.status}</div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1 text-[10px] font-mono pt-2 border-t border-slate-800 text-slate-400">
            <div>Bateria: <span className="text-emerald-400 font-bold">{currentMeta.battery}</span></div>
            <div>Sinal: <span className="text-cyan-400 font-bold">{currentMeta.signal}</span></div>
          </div>
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-w-0 overflow-y-auto bg-[#05070f] p-6 space-y-6">

        <header className="flex flex-col sm:flex-row justify-between items-start sm:items-center bg-[#0a0e1a] border border-slate-800/80 px-6 py-4 rounded-2xl shadow-2xl gap-4">
          <div>
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-xl font-black tracking-tight text-white">
                {activeTab === 'telemetry' && `Centro de Controlo — ${currentMeta.name}`}
                {activeTab === 'athletes' && 'Gestão de Atletas e Dispositivos IoT'}
                {activeTab === 'broker' && 'Estado do Broker Mosquitto & QoS'}
              </h1>
              <span className="bg-cyan-500/10 text-cyan-400 text-[10px] font-mono px-2.5 py-0.5 rounded-full border border-cyan-500/30">
                MQTT WebSocket Gateway
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">Fase II • Mestrado em Informática — Universidade da Maia</p>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-right hidden sm:block">
              <div className="text-[10px] font-mono text-slate-500">PACOTES PROCESSADOS</div>
              <div className="text-sm font-mono font-bold text-cyan-400">{totalPacketsAllAthletes} msg</div>
            </div>
            <div className="h-8 w-px bg-slate-800 hidden sm:block"></div>
            <div className="flex items-center gap-2">
              <div className={`w-2.5 h-2.5 rounded-full ${brokerConnected ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`}></div>
              <span className="text-xs font-bold uppercase tracking-wider text-slate-300">{brokerConnected ? 'ONLINE' : 'OFFLINE'}</span>
            </div>
          </div>
        </header>

        {currentState.alertData && (
          <div className="bg-gradient-to-r from-rose-950 via-red-900 to-rose-950 border border-rose-500/80 rounded-2xl p-4 flex justify-between items-center shadow-2xl shadow-rose-950/50 animate-pulse">
            <div className="flex items-center gap-4">
              <div className="w-10 h-10 rounded-xl bg-rose-500/20 border border-rose-500/50 flex items-center justify-center text-rose-400 font-bold text-lg">
                ⚠️
              </div>
              <div>
                <h3 className="text-rose-200 font-extrabold text-sm uppercase tracking-wide">
                  Alerta Biométrico Crítico ({currentState.alertData.athleteName})
                </h3>
                <p className="text-rose-300 text-xs mt-0.5 font-medium">{currentState.alertData.message}</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right font-mono bg-black/40 px-4 py-2 rounded-xl border border-rose-500/30">
                <div className="text-[9px] text-rose-400 font-semibold uppercase">Latência Broker E2E</div>
                <div className="text-lg font-black text-white">{currentState.alertData.latency} ms</div>
              </div>
              <button onClick={handleDismissAlert} className="text-xs bg-rose-900/60 hover:bg-rose-800 text-white px-3 py-2 rounded-xl border border-rose-700 transition">
                Dispensar
              </button>
            </div>
          </div>
        )}

        {activeTab === 'telemetry' && (
          <div className="space-y-6">

            <div className="bg-[#0a0e1a] border border-slate-800/80 px-6 py-3 rounded-xl flex flex-wrap justify-between items-center gap-3">
              <div className="flex items-center gap-3 text-xs text-slate-300 flex-wrap">
                <span className="font-bold text-slate-100">Estado da Stream:</span>
                <span className={`px-2.5 py-0.5 rounded-full font-mono text-[10px] ${simRunning ? 'bg-emerald-950 text-emerald-400 border border-emerald-800' : 'bg-amber-950 text-amber-400 border border-amber-800'}`}>
                  {simRunning ? `A receber dados (${activeAthleteId})` : 'Stream Pausada'}
                </span>
                <div className="flex items-center gap-1.5 ml-2">
                  {Object.keys(ATHLETES_META).map((id) => (
                    <button
                      key={id}
                      onClick={() => setActiveAthleteId(id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-mono transition ${activeAthleteId === id ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40' : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'}`}
                    >
                      {id} ({athletesUi[id]?.isOnline ? 'ON' : 'OFF'})
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => setSimRunning(!simRunning)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${simRunning ? 'bg-amber-600 hover:bg-amber-500 text-white' : 'bg-emerald-600 hover:bg-emerald-500 text-white'}`}
                >
                  {simRunning ? 'Pausar Receção' : 'Retomar Receção'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">

              <div className="bg-[#0a0e1a] border border-slate-800/80 p-5 rounded-2xl relative overflow-hidden shadow-xl">
                <div className="absolute top-0 right-0 w-24 h-24 bg-cyan-500/5 rounded-full blur-2xl"></div>
                <div className="flex justify-between items-start mb-2">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Batimento Cardíaco</span>
                  <span className="text-[10px] font-mono text-cyan-400 bg-cyan-950/80 px-2 py-0.5 rounded border border-cyan-800">1 Hz</span>
                </div>
                <div className="flex items-baseline gap-2 mt-1">
                  <span className="text-4xl font-black tracking-tight text-white">{currentState.bpm}</span>
                  <span className="text-xs font-bold text-slate-400">BPM</span>
                </div>
                <div className={`mt-3 px-2.5 py-1 rounded-lg text-[10px] font-bold border ${hrZone.bg} ${hrZone.color} inline-block`}>
                  {hrZone.name}
                </div>
              </div>

              <div className="bg-[#0a0e1a] border border-slate-800/80 p-5 rounded-2xl relative overflow-hidden shadow-xl">
                <div className="absolute top-0 right-0 w-24 h-24 bg-emerald-500/5 rounded-full blur-2xl"></div>
                <div className="flex justify-between items-start mb-2">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Aceleração Eixo Y (IMU)</span>
                  <span className="text-[10px] font-mono text-emerald-400 bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-800">50 Hz</span>
                </div>
                <div className="flex items-baseline gap-2 mt-1">
                  <span className="text-4xl font-black tracking-tight text-white">{currentState.imuY}</span>
                  <span className="text-xs font-bold text-slate-400">G-Force</span>
                </div>
                <div className="mt-3 text-[10px] font-mono text-slate-400 flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full ${currentState.isOnline ? 'bg-emerald-400' : 'bg-slate-500'}`}></span>
                  {currentState.isOnline ? 'Vetores Estáveis' : 'Sem stream ativo'}
                </div>
              </div>

              <div className="bg-[#0a0e1a] border border-slate-800/80 p-5 rounded-2xl relative overflow-hidden shadow-xl">
                <div className="absolute top-0 right-0 w-24 h-24 bg-amber-500/5 rounded-full blur-2xl"></div>
                <div className="flex justify-between items-start mb-2">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Fluxo de Dados MQTT</span>
                  <span className="text-[10px] font-mono text-amber-400 bg-amber-950/80 px-2 py-0.5 rounded border border-amber-800">QoS 0/1</span>
                </div>
                <div className="flex items-baseline gap-2 mt-1">
                  <span className="text-4xl font-black tracking-tight text-white">{currentState.packets}</span>
                  <span className="text-xs font-bold text-slate-400">mensagens</span>
                </div>
                <div className="mt-3 text-[10px] font-mono text-slate-400">
                  Tópico: <span className="text-slate-200">{currentMeta.topicPattern}</span>
                </div>
              </div>

              <div className="bg-[#0a0e1a] border border-slate-800/80 p-5 rounded-2xl relative overflow-hidden shadow-xl">
                <div className="absolute top-0 right-0 w-24 h-24 bg-indigo-500/5 rounded-full blur-2xl"></div>
                <div className="flex justify-between items-start mb-2">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Latência E2E Média</span>
                  <span className="text-[10px] font-mono text-indigo-400 bg-indigo-950/80 px-2 py-0.5 rounded border border-indigo-800">500 ms UI</span>
                </div>
                <div className="flex items-baseline gap-2 mt-1">
                  <span className="text-4xl font-black tracking-tight text-white">{currentState.avgLatency}</span>
                  <span className="text-xs font-bold text-slate-400">ms</span>
                </div>
                <div className="mt-3 text-[10px] font-mono text-emerald-400 flex items-center gap-1">
                  <span>✓ Redes Otimizadas</span>
                </div>
              </div>

            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

              <div className="lg:col-span-2 bg-[#0a0e1a] border border-slate-800/80 p-6 rounded-2xl shadow-2xl flex flex-col">
                <div className="flex justify-between items-center mb-6 border-b border-slate-800/80 pb-4">
                  <div>
                    <h3 className="text-sm font-bold text-slate-100">Telemetria Biométrica Continuada ({currentMeta.name})</h3>
                    <p className="text-[11px] text-slate-400">Sincronização em tempo real via Mosquitto Broker WebSocket (9003)</p>
                  </div>
                  <span className="text-xs font-mono text-cyan-400 bg-cyan-950/60 px-3 py-1 rounded-lg border border-cyan-800/50">Dual-Axis Chart</span>
                </div>
                <div className="relative h-80 w-full flex-grow">
                  <Line data={currentState.chartData} options={chartOptions} />
                </div>
              </div>

              <div className="bg-[#0a0e1a] border border-slate-800/80 p-6 rounded-2xl shadow-2xl flex flex-col">
                <div className="flex justify-between items-center mb-4 border-b border-slate-800/80 pb-4">
                  <div>
                    <h3 className="text-sm font-bold text-slate-100">Terminal de Logs & QoS</h3>
                    <p className="text-[11px] text-slate-400">Registo MQTT (Todos os Atletas)</p>
                  </div>
                  <button onClick={() => setLogs([])} className="text-[11px] font-mono text-slate-400 hover:text-white bg-slate-900 px-2.5 py-1 rounded-lg border border-slate-700 transition">
                    Limpar
                  </button>
                </div>

                <div className="bg-[#03050b] border border-slate-900 rounded-xl flex-1 p-3 font-mono text-[11px] space-y-2 overflow-y-auto max-h-[320px]">
                  {logs.length === 0 ? (
                    <div className="text-slate-600 italic text-center pt-8">Sem eventos registados...</div>
                  ) : (
                    logs.map(log => (
                      <div key={log.id} className={`border-l-2 pl-2.5 py-1 bg-slate-950/60 rounded-r ${log.type === 'alert' ? 'border-rose-500 text-rose-300' : log.type === 'warn' ? 'border-amber-500 text-amber-300' : 'border-cyan-500 text-slate-300'}`}>
                        <span className="text-slate-500 mr-2 font-semibold">[{log.time}]</span>
                        {log.msg}
                      </div>
                    ))
                  )}
                </div>
              </div>

            </div>

          </div>
        )}

        {activeTab === 'athletes' && (
          <div className="space-y-6">
            <div className="bg-[#0a0e1a] border border-slate-800/80 p-6 rounded-2xl shadow-xl">
              <h3 className="text-base font-bold text-white mb-1">Atletas Registados no Sistema</h3>
              <p className="text-xs text-slate-400 mb-6">Selecione o atleta ativo para telemetria em tempo real ou configure novos dispositivos IoT.</p>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {['atleta1', 'atleta2'].map((id) => {
                  const meta = ATHLETES_META[id];
                  const state = athletesUi[id] || createInitialAthleteState(id);
                  const isSelected = activeAthleteId === id;

                  return (
                    <div
                      key={id}
                      onClick={() => handleSelectAthlete(id)}
                      className={`border rounded-xl p-5 cursor-pointer transition ${isSelected ? 'bg-cyan-500/10 border-cyan-500/50' : 'bg-[#0f1424] border-slate-800 hover:border-slate-700'}`}
                    >
                      <div className="flex items-center justify-between mb-3">
                        <span className={`w-10 h-10 rounded-full font-bold flex items-center justify-center ${isSelected ? 'bg-cyan-500/20 text-cyan-400' : 'bg-slate-800 text-slate-300'}`}>
                          {meta.initials}
                        </span>
                        <span className={`text-[10px] font-mono px-2.5 py-1 rounded-full border ${state.isOnline ? 'bg-emerald-950 text-emerald-400 border-emerald-800' : 'bg-slate-800 text-slate-400 border-slate-700'}`}>
                          {state.isOnline ? 'Online' : 'Em Espera'}
                        </span>
                      </div>
                      <h4 className="font-bold text-white text-sm">{meta.name}</h4>
                      <p className="text-xs text-slate-400 mt-1">Modalidade: {meta.sport}</p>
                      <div className="mt-4 pt-3 border-t border-slate-800 text-[11px] text-slate-400 space-y-1">
                        <div>Dispositivo: <span className="text-slate-200">{meta.device}</span></div>
                        <div>Tópico MQTT: <span className="text-cyan-400">{meta.topicPattern}</span></div>
                        <div>Pacotes: <span className="text-slate-200 font-mono">{state.packets} msg</span></div>
                      </div>
                    </div>
                  );
                })}

                <div className="border border-slate-800 bg-[#0f1424] rounded-xl p-5 opacity-60">
                  <div className="flex items-center justify-between mb-3">
                    <span className="w-10 h-10 rounded-full bg-slate-800 text-slate-400 font-bold flex items-center justify-center">+</span>
                    <span className="text-[10px] font-mono bg-slate-800 text-slate-400 px-2.5 py-1 rounded-full">Disponível</span>
                  </div>
                  <h4 className="font-bold text-white text-sm">Adicionar Novo Atleta</h4>
                  <p className="text-xs text-slate-400 mt-1">Registar novo sensor IMU + ECG via broker.</p>
                  <button className="mt-6 w-full py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg transition">
                    Configurar Sensor
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'broker' && (
          <div className="space-y-6">
            <div className="bg-[#0a0e1a] border border-slate-800/80 p-6 rounded-2xl shadow-xl space-y-6">
              <div>
                <h3 className="text-base font-bold text-white mb-1">Arquitetura do Broker Mosquitto MQTT</h3>
                <p className="text-xs text-slate-400">Parâmetros de rede e topologia de tópicos configurados para o projeto PulseInSync.</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[#0f1424] border border-slate-800 p-4 rounded-xl space-y-3">
                  <div className="text-xs font-bold text-cyan-400 uppercase tracking-wider">Portas de Comunicação</div>
                  <div className="space-y-2 text-xs font-mono text-slate-300">
                    <div className="flex justify-between py-1 border-b border-slate-800">
                      <span>MQTT TCP Core:</span>
                      <span className="text-emerald-400 font-bold">Porta 1883</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-slate-800">
                      <span>WebSocket Gateway:</span>
                      <span className="text-cyan-400 font-bold">Porta 9003</span>
                    </div>
                    <div className="flex justify-between py-1">
                      <span>Modo Anónimo:</span>
                      <span className="text-emerald-400 font-bold">Ativo (allow_anonymous true)</span>
                    </div>
                  </div>
                </div>

                <div className="bg-[#0f1424] border border-slate-800 p-4 rounded-xl space-y-3">
                  <div className="text-xs font-bold text-cyan-400 uppercase tracking-wider">Hierarquia de Tópicos Ativos</div>
                  <div className="space-y-2 text-xs font-mono text-slate-300">
                    <div className="py-1 border-b border-slate-800">pulseinsync/+/imu (50Hz / 20ms, QoS 0)</div>
                    <div className="py-1 border-b border-slate-800">pulseinsync/+/ecg (1Hz / 1000ms, QoS 0)</div>
                    <div className="py-1 border-b border-slate-800">pulseinsync/+/alarmes/queda (QoS 1)</div>
                    <div className="py-1">pulseinsync/+/alarmes/arritmia (QoS 1)</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

      </main>
    </div>
  );
}