import { useState, useEffect, useRef } from 'react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';

type FeatureType = 'temp' | 'hum' | 'current_1' | 'current_2';

interface Device {
  id: number;
  name: string;
  current1On: boolean;
  current2On: boolean;
}

interface DataPoint {
  timestamp: string;
  temp: number;
  hum: number;
  current_1: number;
  current_2: number;
}

interface DeviceInfo {
  device_name: string;
  online: boolean;
  last_seen: string | null;
}

export default function App() {
  const [startDateTime, setStartDateTime] = useState('');
  const [endDateTime, setEndDateTime] = useState('');
  const [feature1, setFeature1] = useState<FeatureType>('temp');
  const [feature2, setFeature2] = useState<FeatureType>('hum');
  const [chartData, setChartData] = useState<DataPoint[]>([]);
  const [isRealTime, setIsRealTime] = useState(true);
  const [selectedFeatures, setSelectedFeatures] = useState<FeatureType[]>(['temp', 'hum']);
  const [devices] = useState<Device[]>([
    { id: 1, name: 'Device A', current1On: true, current2On: true },
    { id: 2, name: 'Device B', current1On: true, current2On: true },
    // add more or fetch via API later
  ]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<number>(1);
  const [currentValues, setCurrentValues] = useState<DataPoint>({
    timestamp: '',
    temp: 0,
    hum: 0,
    current_1: 0,
    current_2: 0,
  });
  const [deviceInfo, setDeviceInfo] = useState<DeviceInfo>({
    device_name: 'Unknown',
    online: false,
    last_seen: null,
  });
  const [wsStatus, setWsStatus] = useState<'connecting' | 'open' | 'error' | 'closed'>('connecting');

  const wsRef = useRef<WebSocket | null>(null);

  const selectedDevice = devices.find((d) => d.id === selectedDeviceId) || devices[0];

  // ── Improved modern color palette (2025–2026 friendly, good contrast) ──
  const features: { value: FeatureType; label: string; color: string }[] = [
    { value: 'temp',      label: 'Temperature (°C)', color: '#ef4444' }, // red-500   vivid warm
    { value: 'hum',       label: 'Humidity (%)',     color: '#06b6d4' }, // cyan-500  fresh
    { value: 'current_1', label: 'Current 1 (A)',    color: '#8b5cf6' }, // violet-500
    { value: 'current_2', label: 'Current 2 (A)',    color: '#f59e0b' }, // amber-500
  ];

  // WebSocket connection
  useEffect(() => {
    const wsUrl = '/ws/cooler/'; // ← Uses Vite proxy → ws://localhost:8000/ws/cooler/
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      console.log('WebSocket connected');
      setWsStatus('open');
      ws.send(
        JSON.stringify({
          action: 'subscribe',
          device_id: selectedDeviceId,
        })
      );
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);

        if (msg.type === 'error') {
          console.error('Server error:', msg.message);
          alert(msg.message);
          return;
        }

        if (msg.type === 'subscribed') {
          console.log('Subscribed to device', msg.device_id);
          setIsRealTime(true);
        }

        if (msg.type === 'initial' || msg.type === 'live_update') {
          if (msg.mode === 'live') {
            setDeviceInfo({
              device_name: msg.device_name || 'Unknown',
              online: msg.online ?? false,
              last_seen: msg.last_seen,
            });

            if (msg.data?.length > 0) {
              const formatted = msg.data.map((p: any) => ({
                timestamp: p.timestamp,
                temp: p.temp,
                hum: p.hum,
                current_1: p.current_1,
                current_2: p.current_2,
              }));
              setChartData(formatted);
              setCurrentValues(formatted[formatted.length - 1]);
            }
          }
        }

        if (msg.type === 'new_data' && isRealTime) {
          const p = msg.data;
          if (!p) return;

          const newPoint = {
            timestamp: p.timestamp,
            temp: p.temp,
            hum: p.hum,
            current_1: p.current_1,
            current_2: p.current_2,
          };

          setChartData((prev) => {
            const updated = [...prev, newPoint];
            if (updated.length > 180) updated.shift(); // keep last ~3 hours @ 1/min
            return updated;
          });

          setCurrentValues(newPoint);
        }

        if (msg.type === 'historical') {
          if (msg.mode === 'historical') {
            const formatted = msg.data.map((p: any) => ({
              timestamp: p.timestamp,
              temp: p.temp,
              hum: p.hum,
              current_1: p.current_1,
              current_2: p.current_2,
            }));
            setChartData(formatted);
            setDeviceInfo((prev) => ({
              ...prev,
              device_name: msg.device_name || prev.device_name,
            }));
          }
        }

        if (msg.type === 'mode_changed') {
          if (msg.mode === 'live') {
            setIsRealTime(true);
          }
        }
      } catch (err) {
        console.error('Failed to parse WS message', err);
      }
    };

    ws.onerror = (err) => {
      console.error('WebSocket error:', err);
      setWsStatus('error');
    };

    ws.onclose = () => {
      console.log('WebSocket closed');
      setWsStatus('closed');
    };

    return () => {
      ws.close();
    };
  }, [selectedDeviceId]);

  const handleViewHistorical = () => {
    if (!startDateTime || !endDateTime) {
      alert('Select start and end time');
      return;
    }

    const start = new Date(startDateTime).toISOString();
    const end = new Date(endDateTime).toISOString();

    if (new Date(start) >= new Date(end)) {
      alert('End must be after start');
      return;
    }

    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          action: 'get_range',
          start,
          end,
        })
      );
      setIsRealTime(false);
    } else {
      alert('Not connected to WebSocket');
    }
  };

  const handleBackToNow = () => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          action: 'go_live',
        })
      );
    }
    setIsRealTime(true);
    setStartDateTime('');
    setEndDateTime('');
  };

  const getFeatureLabel = (f: FeatureType) =>
    features.find((x) => x.value === f)?.label || f;

  const getFeatureColor = (f: FeatureType) =>
    features.find((x) => x.value === f)?.color || '#8884d8';

  const toggleFeature = (feature: FeatureType) => {
    setSelectedFeatures((prev) =>
      prev.includes(feature) ? prev.filter((f) => f !== feature) : [...prev, feature]
    );
  };

  const toggleDeviceCurrent = (type: 'current1' | 'current2') => {
    alert(`Toggling ${type} – implement command sending when needed`);
  };

  return (
    <div className="min-h-screen bg-gray-50 p-4 md:p-8">
      <div className="max-w-7xl mx-auto">
        <h1 className="text-2xl md:text-3xl font-bold mb-8 text-gray-800">
          Cooler Monitoring Dashboard
        </h1>

        <div className="flex flex-col lg:flex-row gap-6">
          {/* Controls */}
          <div className="w-full lg:w-80 flex-shrink-0">
            <div className="bg-white rounded-lg shadow p-6 sticky top-8">
              <h2 className="text-lg font-semibold mb-4">Controls</h2>

              {/* Device select + status */}
              <div className="mb-6">
                <label className="block text-sm font-medium mb-2">Device</label>
                <select
                  value={selectedDeviceId}
                  onChange={(e) => setSelectedDeviceId(Number(e.target.value))}
                  className="w-full border rounded p-2"
                >
                  {devices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} (ID: {d.id})
                    </option>
                  ))}
                </select>

                <div className="mt-3 text-sm space-y-1">
                  <div>
                    Status:{' '}
                    <span className={deviceInfo.online ? 'text-green-600' : 'text-red-600'}>
                      {deviceInfo.online ? 'Online' : 'Offline'}
                    </span>
                  </div>
                  <div>
                    WebSocket:{' '}
                    <span
                      className={
                        wsStatus === 'open'
                          ? 'text-green-600 font-medium'
                          : wsStatus === 'error'
                          ? 'text-red-600 font-medium'
                          : wsStatus === 'closed'
                          ? 'text-orange-600'
                          : 'text-gray-500'
                      }
                    >
                      {wsStatus.toUpperCase()}
                    </span>
                  </div>
                </div>
              </div>

              {/* Feature comparison selectors */}
              <div className="mb-6">
                <label className="block text-sm font-medium mb-2">Compare (X vs Y)</label>
                <select
                  value={feature1}
                  onChange={(e) => setFeature1(e.target.value as FeatureType)}
                  className="w-full border rounded p-2 mb-3"
                >
                  {features.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
                <select
                  value={feature2}
                  onChange={(e) => setFeature2(e.target.value as FeatureType)}
                  className="w-full border rounded p-2"
                >
                  {features.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Time series checkboxes */}
              <div className="mb-6">
                <h3 className="text-sm font-semibold mb-2">Time Series</h3>
                {features.map((f) => (
                  <label key={f.value} className="flex items-center mb-1">
                    <input
                      type="checkbox"
                      checked={selectedFeatures.includes(f.value)}
                      onChange={() => toggleFeature(f.value)}
                      className="mr-2"
                    />
                    <span className="text-sm">{f.label}</span>
                  </label>
                ))}
              </div>

              {/* Historical range */}
              <div className="border-t pt-4">
                <h3 className="text-sm font-semibold mb-3">Historical Data</h3>
                <input
                  type="datetime-local"
                  value={startDateTime}
                  onChange={(e) => setStartDateTime(e.target.value)}
                  className="w-full border rounded p-2 mb-3"
                />
                <input
                  type="datetime-local"
                  value={endDateTime}
                  onChange={(e) => setEndDateTime(e.target.value)}
                  className="w-full border rounded p-2 mb-3"
                />
                <button
                  onClick={handleViewHistorical}
                  className="w-full bg-blue-700 text-white py-2 rounded hover:bg-blue-800 mb-2"
                >
                  Load Range
                </button>
                {!isRealTime && (
                  <button
                    onClick={handleBackToNow}
                    className="w-full bg-green-600 text-white py-2 rounded hover:bg-green-700"
                  >
                    Back to Live
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Charts area */}
          <div className="flex-1">
            {/* Live values */}
            {isRealTime && (
              <div className="bg-white rounded-lg shadow p-6 mb-6">
                <h2 className="text-xl font-semibold mb-4">
                  Live Values – {deviceInfo.device_name}
                  {deviceInfo.online && <span className="ml-3 text-sm text-green-600">● Live</span>}
                </h2>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="p-4 bg-red-50 rounded">
                    <div className="text-sm text-gray-600">Temperature</div>
                    <div className="text-2xl font-bold">{currentValues.temp.toFixed(1)} °C</div>
                  </div>
                  <div className="p-4 bg-cyan-50 rounded">
                    <div className="text-sm text-gray-600">Humidity</div>
                    <div className="text-2xl font-bold">{currentValues.hum.toFixed(1)} %</div>
                  </div>
                  <div className="p-4 bg-violet-50 rounded">
                    <div className="text-sm text-gray-600">Current 1</div>
                    <div className="text-2xl font-bold">{currentValues.current_1.toFixed(2)} A</div>
                  </div>
                  <div className="p-4 bg-amber-50 rounded">
                    <div className="text-sm text-gray-600">Current 2</div>
                    <div className="text-2xl font-bold">{currentValues.current_2.toFixed(2)} A</div>
                  </div>
                </div>
              </div>
            )}

            {/* Comparison chart (X vs Y) */}
            <div className="bg-white rounded-lg shadow p-6 mb-6">
              <h2 className="text-xl font-semibold mb-4">
                {getFeatureLabel(feature2)} vs {getFeatureLabel(feature1)}
              </h2>
              <ResponsiveContainer width="100%" height={400}>
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey={feature1} />
                  <YAxis />
                  <Tooltip />
                  <Legend />
                  <Line
                    type="monotone"
                    dataKey={feature2}
                    stroke={getFeatureColor(feature2)}
                    strokeWidth={2.5}
                    dot={false}
                    activeDot={{ r: 6 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>

            {/* Main time series chart */}
            <div className="bg-white rounded-lg shadow p-6">
              <h2 className="text-xl font-semibold mb-4">Sensors Over Time</h2>
              <ResponsiveContainer width="100%" height={400}>
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis
                    dataKey="timestamp"
                    angle={-45}
                    textAnchor="end"
                    height={70}
                    interval="preserveStartEnd"
                  />
                  <YAxis />
                  <Tooltip />
                  <Legend verticalAlign="top" height={36} />
                  {selectedFeatures.map((f) => {
                    const isCurrent = f === 'current_1' || f === 'current_2';
                    return (
                      <Line
                        key={f}
                        type="monotone"
                        dataKey={f}
                        stroke={getFeatureColor(f)}
                        strokeWidth={isCurrent ? 2.5 : 2}
                        dot={false}
                        name={getFeatureLabel(f)}
                        isAnimationActive={false}
                        activeDot={{ r: 6, strokeWidth: 1 }}
                      />
                    );
                  })}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}