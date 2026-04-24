/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Mic, 
  MicOff, 
  MessageSquare, 
  ListTodo, 
  HelpCircle, 
  BookOpen, 
  ArrowRight,
  Settings,
  Link as LinkIcon,
  ShieldCheck,
  ChevronRight,
  Sparkles,
  RefreshCw
} from 'lucide-react';
import { useMeetingProcessor } from './hooks/useMeetingProcessor';
import Markdown from 'react-markdown';

export default function App() {
  const {
    isRecording,
    transcript,
    interimTranscript,
    summary,
    isProcessing,
    flashAnswer,
    setFlashAnswer,
    qaHistory,
    connectionStatus,
    userProfile,
    excludeSelf,
    setExcludeSelf,
    useGoogle,
    setUseGoogle,
    isProfiling,
    startRecording,
    stopRecording,
    resetSpeechEngine,
    priorContext,
    setPriorContext,
    processMeeting,
    uploadVoiceSample
  } = useMeetingProcessor();

  const getStatusDisplay = () => {
    switch (connectionStatus) {
      case 'active': return { label: "Listening: Active Session", color: "bg-red-500", text: "text-red-500" };
      case 'retrying': return { label: "Reconnecting: Network Stabilizing", color: "bg-amber-500", text: "text-amber-500" };
      case 'linking': return { label: "Initializing: Syncing Bot", color: "bg-blue-500", text: "text-blue-500" };
      case 'error': return { label: "Offline: Check Microphone/Internet", color: "bg-gray-400", text: "text-gray-400" };
      default: return { label: "Standby: Monitoring Ready", color: "bg-brand-primary", text: "text-brand-primary" };
    }
  };

  const status = getStatusDisplay();
  const [aiHealth, setAiHealth] = useState<'checking' | 'ok' | 'fail' | 'quota_exceeded'>('checking');

  useEffect(() => {
    import('./lib/gemini').then(({ testApiKey }) => {
      testApiKey().then(status => setAiHealth(status));
    });
  }, []);

  const [activeTab, setActiveTab] = useState<'transcript' | 'insights' | 'qa'>('transcript');
  const [meetingUrl, setMeetingUrl] = useState('');
  const [isBotJoining, setIsBotJoining] = useState(false);
  const [isAutoScrollEnabled, setIsAutoScrollEnabled] = useState(true);
  const [showOllamaHelp, setShowOllamaHelp] = useState(false);
  
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isAutoScrollEnabled && bottomRef.current) {
      bottomRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [transcript, interimTranscript, isAutoScrollEnabled]);

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const target = e.currentTarget;
    const isAtBottom = target.scrollHeight - target.scrollTop <= target.clientHeight + 150;
    setIsAutoScrollEnabled(isAtBottom);
  };

  const handleBotJoin = () => {
    if (!meetingUrl) return;
    setIsBotJoining(true);
    setTimeout(() => {
      setIsBotJoining(false);
      startRecording();
    }, 2000);
  };

  return (
    <div className="min-h-screen flex flex-col bg-brand-bg font-sans text-brand-text-main overflow-hidden">
      {/* Header */}
      <header className="px-10 py-4 border-b border-brand-border bg-brand-card flex justify-between items-center shrink-0 shadow-sm z-20">
        <div className="flex items-center gap-6">
          <h1 className="text-xl font-bold tracking-tight">
            Scribe<span className="text-brand-primary">AI</span>
          </h1>
          
          <div className={`flex items-center gap-4 text-xs font-semibold ${status.text}`}>
            <div className="flex items-center gap-2 px-3 py-1.5 bg-brand-bg rounded-lg border border-brand-border/50">
              <motion.div 
                animate={{ scale: [1, 1.2, 1], opacity: [1, 0.5, 1] }} 
                transition={{ duration: 2, repeat: Infinity }}
                className={`w-2 h-2 rounded-full ${status.color}`} 
              />
              {status.label}
            </div>

            {(connectionStatus === 'error' || connectionStatus === 'retrying') && (
              <button 
                onClick={resetSpeechEngine}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-brand-border rounded-lg text-[10px] font-bold text-brand-text-main hover:bg-gray-50 transition-all shadow-sm"
              >
                <RefreshCw className="w-3 h-3" />
                Reset Engine
              </button>
            )}
          </div>
        </div>
        
        <div className="flex items-center gap-3">
          <button 
            onClick={() => {
              if (activeTab === 'transcript') setActiveTab('insights');
              else if (activeTab === 'insights') setActiveTab('qa');
              else setActiveTab('transcript');
            }}
            className="px-4 py-2 border border-brand-border rounded-lg text-xs font-bold hover:bg-gray-50 transition-all text-brand-text-sub"
          >
            {activeTab === 'transcript' ? 'View Insights' : activeTab === 'insights' ? 'View Q&A History' : 'View Transcript'}
          </button>

          <button 
            onClick={isRecording ? stopRecording : handleBotJoin}
            className={`px-6 py-2 rounded-lg text-xs font-bold transition-all shadow-md active:scale-95 ${
              isRecording 
                ? 'bg-red-500 text-white hover:bg-red-600 shadow-red-200' 
                : 'bg-brand-primary text-white hover:bg-blue-700 shadow-blue-100'
            }`}
          >
            {isBotJoining ? (
              <div className="flex items-center gap-2">
                <RefreshCw className="w-3 h-3 animate-spin" />
                Joining...
              </div>
            ) : isRecording ? (
              <div className="flex items-center gap-2">
                <MicOff className="w-3 h-3" />
                Stop Tracking
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Mic className="w-3 h-3" />
                Start Tracking
              </div>
            )}
          </button>
        </div>
      </header>

      <main className="flex-1 overflow-hidden grid grid-cols-[320px_1fr] gap-6 px-10 py-6">
        {/* Sidebar */}
        <aside className="flex flex-col gap-5 overflow-y-auto pr-2">
          {/* Meeting Info Card */}
          <div className="bg-brand-card border border-brand-border rounded-xl p-5 space-y-3">
            <span className="text-[11px] uppercase tracking-wider text-brand-text-sub font-semibold">Current Meeting</span>
            <div>
              <h2 className="text-lg font-bold leading-tight">Project Synapse Sync</h2>
              <p className="text-sm text-brand-text-sub mt-1">
                {isRecording ? "Started just now" : "Waiting to start"}
              </p>
            </div>
            
            <div className="space-y-2">
              <div className="bg-brand-accent-bg p-2 rounded-md font-mono text-[11px] text-brand-primary break-all border border-blue-50">
                {meetingUrl || "https://meet.internal.corp/xjh-772-asq"}
              </div>
              <input 
                type="text" 
                placeholder="Update meeting link..." 
                className="w-full text-[11px] p-2 border border-brand-border rounded-md focus:outline-none focus:border-brand-primary bg-transparent"
                value={meetingUrl}
                onChange={(e) => setMeetingUrl(e.target.value)}
              />
            </div>
          </div>

          {/* New Topic Context Card */}
          <div className="bg-brand-card border border-brand-border rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-3 h-3 text-brand-primary" />
              <span className="text-[11px] uppercase tracking-wider text-brand-text-sub font-semibold">Topic Context</span>
            </div>
            <textarea 
              rows={3}
              placeholder='e.g. ".net interview", "System architecture review"' 
              className="w-full text-[11px] p-2 border border-brand-border rounded-md focus:outline-none focus:border-brand-primary bg-transparent resize-none leading-relaxed"
              value={priorContext}
              onChange={(e) => setPriorContext(e.target.value)}
            />
            <p className="text-[9px] text-brand-text-sub italic">
              AI will use this to predict niche words and answers.
            </p>
          </div>

          {/* Participants Card */}
          <div className="bg-brand-card border border-brand-border rounded-xl p-5">
            <span className="text-[11px] uppercase tracking-wider text-brand-text-sub font-semibold mb-3 block">Participants (2)</span>
            <div className="space-y-3 text-sm">
              <div className="flex items-center gap-2">
                <div className="w-1.5 h-1.5 rounded-full bg-brand-primary" />
                <span>You (AI Assistant)</span>
              </div>
              <div className="flex items-center gap-2 text-brand-text-sub">
                <div className="w-1.5 h-1.5 rounded-full bg-gray-300" />
                <span>Waiting for meeting link...</span>
              </div>
            </div>
          </div>

          {/* Q&A / Action Card */}
          <div className="bg-brand-card border border-brand-border rounded-xl p-5 mb-5 shadow-sm">
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] uppercase tracking-wider text-brand-text-sub font-semibold">Self-Interviewer Tools</span>
                <button 
                  onClick={processMeeting}
                  disabled={!transcript || isProcessing}
                  className="flex items-center gap-2 px-3 py-1.5 bg-brand-primary text-white rounded-md text-[10px] font-bold hover:bg-opacity-90 transition-all disabled:opacity-30"
                >
                  {isProcessing ? <RefreshCw className="w-3 h-3 animate-spin"/> : <Sparkles className="w-3 h-3"/>}
                  Force Analyze
                </button>
              </div>
              <p className="text-[10px] text-brand-text-sub italic leading-tight bg-gray-50 p-2 rounded">
                <b>Use Force Analyze:</b> If real-time detection misses a technical question, or if you want an instant summary of the latest context.
              </p>
            </div>
          </div>

          <div className="bg-brand-card border border-brand-border rounded-xl p-5">
            <span className="text-[11px] uppercase tracking-wider text-brand-text-sub font-semibold mb-3 block">AI Backbone</span>
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex flex-col">
                  <span className="text-sm font-bold text-brand-text-main">Use Google</span>
                  <span className="text-[10px] text-brand-text-sub">Gemini 1.5 Flash (Cloud)</span>
                </div>
                <button 
                  onClick={() => setUseGoogle(!useGoogle)}
                  className={`w-10 h-5 rounded-full p-1 transition-colors ${useGoogle ? 'bg-brand-primary' : 'bg-gray-200'}`}
                >
                  <div className={`w-3 h-3 bg-white rounded-full transition-transform ${useGoogle ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </div>

              {!useGoogle && (
                <div className="mt-2 space-y-2">
                  <div className="p-3 bg-brand-accent-bg/30 rounded-lg border border-brand-border/50">
                    <p className="text-[10px] text-brand-text-sub leading-relaxed">
                      <span className="font-bold text-brand-primary">Mode: Free/Offline</span><br />
                      Connecting: <code className="bg-gray-100 px-1 rounded">127.0.0.1:11434</code> (Ollama). <br />
                      Fallback: <span className="italic">Microsoft Phi-3</span>
                    </p>
                  </div>
                  <button 
                    onClick={() => setShowOllamaHelp(!showOllamaHelp)}
                    className="flex items-center gap-1 text-[10px] text-brand-primary font-bold hover:underline"
                  >
                    <Settings className="w-3 h-3" />
                    How to setup Ollama?
                  </button>
                  {showOllamaHelp && (
                    <div className="p-3 bg-brand-primary/5 rounded-lg border border-brand-primary/20 text-[10px] text-brand-primary leading-tight">
                      <b>Step 1:</b> Run <code>ollama run phi3</code> in your terminal.<br/>
                      <b>Step 2:</b> Set Environment Variable: <br/> <code>OLLAMA_ORIGINS="*"</code><br/>
                      <b>Step 3:</b> Restart Ollama.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Voice Profile Card */}
          <div className="bg-brand-card border border-brand-border rounded-xl p-5">
            <span className="text-[11px] uppercase tracking-wider text-brand-text-sub font-semibold mb-3 block">My Voice Profile</span>
            {userProfile?.isProfiled ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-brand-primary">
                    <ShieldCheck className="w-4 h-4" />
                    <span className="text-sm font-bold">Voice Active</span>
                  </div>
                  <button 
                    onClick={() => setExcludeSelf(!excludeSelf)}
                    className={`w-10 h-5 rounded-full p-1 transition-colors ${excludeSelf ? 'bg-brand-primary' : 'bg-gray-200'}`}
                  >
                    <div className={`w-3 h-3 bg-white rounded-full transition-transform ${excludeSelf ? 'translate-x-5' : 'translate-x-0'}`} />
                  </button>
                </div>
                
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] font-bold text-brand-text-sub uppercase tracking-tight">Intelligence Mode</span>
                  <p className="text-[10px] text-brand-text-sub italic leading-relaxed">
                    {excludeSelf 
                      ? "ScribeAI will ignore your voice and focus only on others." 
                      : "ScribeAI will respond to both you and other speakers."}
                  </p>
                </div>

                <button 
                  onClick={() => {
                    const el = document.getElementById('voice-upload') as HTMLInputElement;
                    if (el) el.click();
                  }}
                  className="text-[10px] underline text-brand-text-sub hover:text-brand-primary font-medium"
                >
                  Recalibrate Voice
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-[11px] text-brand-text-sub leading-tight">
                  Upload a 10s voice sample so ScribeAI can ignore your voice and focus on others.
                </p>
                <button 
                  onClick={() => {
                    const el = document.getElementById('voice-upload') as HTMLInputElement;
                    if (el) el.click();
                  }}
                  disabled={isProfiling}
                  className="w-full py-2 border-2 border-dashed border-brand-border rounded-md text-[11px] font-bold text-brand-text-sub hover:border-brand-primary hover:text-brand-primary transition-all flex items-center justify-center gap-2"
                >
                  {isProfiling ? (
                    <RefreshCw className="w-3 h-3 animate-spin" />
                  ) : (
                    <Mic className="w-3 h-3" />
                  )}
                  {isProfiling ? "Analyzing..." : "Capture My Voice"}
                </button>
              </div>
            )}
            <input 
              id="voice-upload"
              type="file" 
              accept="audio/*" 
              className="hidden" 
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) uploadVoiceSample(file);
              }}
            />
          </div>

          <div className="mt-auto p-4 bg-brand-accent-bg/50 rounded-xl border border-blue-50">
            <div className="flex items-center gap-2 text-[10px] font-bold text-brand-primary uppercase tracking-widest mb-2">
              <ShieldCheck className="w-3 h-3" />
              <span>Secure Session</span>
              <span className={`ml-auto px-1.5 py-0.5 rounded-full text-[8px] ${
                aiHealth === 'ok' ? 'bg-green-100 text-green-700' : 
                aiHealth === 'quota_exceeded' ? 'bg-yellow-100 text-yellow-700 font-bold' : 
                aiHealth === 'fail' ? 'bg-red-100 text-red-700 font-black animate-pulse' : 'bg-gray-100 text-gray-700'
              }`}>
                AI: {aiHealth === 'ok' ? 'ONLINE' : aiHealth === 'quota_exceeded' ? 'LIMIT HIT' : aiHealth === 'fail' ? 'KEY ERROR' : 'CHECKING...'}
              </span>
            </div>
            {aiHealth === 'fail' && (
              <p className="text-[9px] text-red-600 font-medium leading-tight mb-2 bg-red-50 p-2 rounded border border-red-100">
                ⚠️ API key issue detected. Go to Settings and ensure GEMINI_API_KEY is properly set.
              </p>
            )}
            {aiHealth === 'quota_exceeded' && (
              <p className="text-[9px] text-yellow-700 font-medium leading-tight mb-2 bg-yellow-50 p-2 rounded border border-yellow-100">
                ⚠️ Google API Quota Exceeded. Please toggle <b>"Use Google" OFF</b> above to switch to the Free/Offline fallback.
              </p>
            )}
            <p className="text-[10px] text-brand-text-sub leading-relaxed">
              Transcript data is encrypted and processed via Google Cloud.
            </p>
          </div>
        </aside>

        {/* Content Area */}
        <div className="flex flex-col gap-6 overflow-hidden">
          {/* Main Content Card */}
          <div className="flex-1 bg-brand-card border border-brand-border rounded-xl flex flex-col overflow-hidden">
            {/* Nav Tabs */}
            <div className="flex px-5 border-b border-brand-border/50 justify-between items-center">
              <div className="flex">
                <button 
                  onClick={() => setActiveTab('transcript')}
                  className={`py-4 px-2 text-sm font-semibold transition-all border-b-2 mr-6 ${
                    activeTab === 'transcript' ? 'border-brand-primary text-brand-primary' : 'border-transparent text-brand-text-sub hover:text-brand-text-main'
                  }`}
                >
                  Live Transcript
                </button>
                <button 
                  onClick={() => setActiveTab('insights')}
                  className={`py-4 px-2 text-sm font-semibold transition-all border-b-2 mr-6 ${
                    activeTab === 'insights' ? 'border-brand-primary text-brand-primary' : 'border-transparent text-brand-text-sub hover:text-brand-text-main'
                  }`}
                >
                  Live Insights
                </button>
                <button 
                  onClick={() => setActiveTab('qa')}
                  className={`py-4 px-2 text-sm font-semibold transition-all border-b-2 ${
                    activeTab === 'qa' ? 'border-brand-primary text-brand-primary' : 'border-transparent text-brand-text-sub hover:text-brand-text-main'
                  }`}
                >
                  Q&A History
                </button>
              </div>
              
              {activeTab === 'transcript' && (
                <button 
                  onClick={() => setIsAutoScrollEnabled(!isAutoScrollEnabled)}
                  className={`flex items-center gap-2 px-3 py-1 rounded-full text-[10px] font-bold transition-all border ${
                    isAutoScrollEnabled 
                      ? 'bg-brand-primary/10 text-brand-primary border-brand-primary/20' 
                      : 'bg-gray-100 text-gray-500 border-gray-200'
                  }`}
                >
                  <div className={`w-1.5 h-1.5 rounded-full ${isAutoScrollEnabled ? 'bg-brand-primary animate-pulse' : 'bg-gray-400'}`} />
                  {isAutoScrollEnabled ? 'Auto-scroll Active' : 'Scroll Locked'}
                </button>
              )}
            </div>

            <div 
              ref={scrollContainerRef}
              onScroll={handleScroll}
              className="flex-1 overflow-y-auto p-6 relative"
            >
              <AnimatePresence>
                {flashAnswer && activeTab !== 'qa' && (
                  <motion.div
                    initial={{ opacity: 0, y: 20, scale: 0.9 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.9 }}
                    className="absolute bottom-6 right-6 w-[400px] max-h-[500px] overflow-y-auto bg-brand-primary text-white p-6 rounded-2xl shadow-2xl z-50 border border-white/20 custom-scrollbar"
                  >
                    <div className="flex items-center gap-2 mb-4 sticky top-0 bg-brand-primary z-10 py-1">
                      <div className="bg-white/20 p-1.5 rounded-lg active:scale-95 transition-transform cursor-pointer" onClick={() => setFlashAnswer(null)}>
                        <HelpCircle className="w-4 h-4" />
                      </div>
                      <span className="text-[10px] font-bold uppercase tracking-widest">
                        {flashAnswer.answer.length === 0 ? "AI is Thinking..." : "Deep Insight Generated"}
                      </span>
                      {flashAnswer.answer.length === 0 && <RefreshCw className="w-3 h-3 animate-spin"/>}
                    </div>
                    <p className="text-sm font-bold leading-tight mb-4 border-b border-white/10 pb-3">"{flashAnswer.question}"</p>
                    <div className="text-[13px] text-blue-50 leading-relaxed font-medium whitespace-pre-wrap">
                      {flashAnswer.answer || "Processing technical context..."}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <AnimatePresence mode="wait">
                {activeTab === 'transcript' ? (
                  <motion.div 
                    key="transcript"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="flex flex-col items-center w-full"
                  >
                    <div className="w-full max-w-[800px] bg-white border border-brand-border shadow-sm rounded-lg p-10 min-h-[70vh] relative">
                      {!transcript && !interimTranscript && !isRecording && (
                        <div className="h-full flex flex-col items-center justify-center py-20 opacity-40">
                          <Mic className="w-12 h-12 mb-4" />
                          <p className="text-sm font-medium">Capture will appear here...</p>
                        </div>
                      )}
                      <div className="space-y-6 pb-[10vh]">
                        <p className="text-lg text-brand-text-main leading-relaxed font-medium whitespace-pre-wrap">
                          {transcript}
                        </p>
                        {interimTranscript && (
                          <div className="p-4 bg-brand-accent-bg/50 rounded-lg border-l-4 border-brand-primary animate-pulse">
                            <p className="text-lg text-brand-primary font-bold italic">
                              {interimTranscript}...
                            </p>
                          </div>
                        )}
                      </div>
                      <div ref={bottomRef} className="h-10" />
                    </div>
                  </motion.div>
                ) : activeTab === 'insights' ? (
                  <motion.div 
                    key="insights"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="space-y-8"
                  >
                    {!summary && !isProcessing && (
                      <div className="text-center py-20 flex flex-col items-center">
                        <Sparkles className="w-10 h-10 text-brand-primary/20 mb-4" />
                        <p className="text-sm text-brand-text-sub mb-6">Process meeting to see insights</p>
                        <button 
                          onClick={processMeeting}
                          disabled={!transcript}
                          className="px-6 py-2 bg-brand-text-main text-white rounded-md text-sm font-medium hover:bg-black transition-colors disabled:opacity-20"
                        >
                          Extract Insights
                        </button>
                      </div>
                    )}

                    {isProcessing && (
                      <div className="flex flex-col items-center justify-center py-20 gap-4">
                        <RefreshCw className="w-6 h-6 animate-spin text-brand-primary" />
                        <p className="text-xs font-semibold uppercase tracking-widest text-brand-text-sub">Refining Context...</p>
                      </div>
                    )}

                    {summary && (
                      <div className="space-y-8 pb-10">
                        <section className="bg-brand-accent-bg/30 p-6 rounded-xl border border-blue-50/50">
                          <span className="text-[11px] uppercase tracking-wider text-brand-primary font-bold mb-3 block">Real-time Summary</span>
                          <h3 className="text-2xl font-bold mb-4">{summary.headline}</h3>
                          <ul className="space-y-4">
                            {summary.keyPoints.map((kp, i) => (
                              <li key={i} className="relative pl-5 text-sm font-medium text-brand-text-sub before:content-[''] before:absolute before:left-0 before:top-2 before:w-1.5 before:h-1.5 before:bg-brand-primary before:rounded-full">
                                {kp.point}
                              </li>
                            ))}
                          </ul>
                        </section>

                        <section>
                          <span className="text-[11px] uppercase tracking-wider text-brand-text-sub font-bold mb-4 block">Session Q&A History</span>
                          <div className="space-y-4">
                            {summary.questions.map((qa, i) => (
                              <div key={i} className="border-l-2 border-brand-primary pl-4 py-1">
                                <div className="text-sm font-bold text-brand-text-main mb-1">"{qa.question}"</div>
                                <div className="text-sm text-brand-text-sub leading-relaxed">{qa.answer}</div>
                              </div>
                            ))}
                            {summary.questions.length === 0 && (
                              <p className="text-sm italic text-brand-text-sub">No questions captured in summary yet.</p>
                            )}
                          </div>
                        </section>

                        <section className="p-5 border border-brand-border rounded-xl">
                          <span className="text-[11px] uppercase tracking-wider text-brand-text-sub font-bold mb-3 block">Next Steps</span>
                          <div className="flex flex-wrap gap-2">
                            {summary.nextSteps.map((step, i) => (
                              <span key={i} className="px-3 py-1 bg-gray-100 rounded-full text-[11px] font-medium text-brand-text-main">
                                {step}
                              </span>
                            ))}
                          </div>
                        </section>
                      </div>
                    )}
                  </motion.div>
                ) : (
                  <motion.div
                    key="qa"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="space-y-6"
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px] uppercase tracking-wider text-brand-text-sub font-bold">Comprehensive Q&A History</span>
                      <span className="text-[10px] text-brand-text-sub font-medium">{qaHistory.length} total entries</span>
                    </div>
                    {qaHistory.length === 0 ? (
                      <div className="text-center py-20 opacity-40">
                        <HelpCircle className="w-12 h-12 mx-auto mb-4" />
                        <p className="text-sm">No quick answers generated yet.</p>
                      </div>
                    ) : (
                      <div className="space-y-6">
                        {qaHistory.map((qa, i) => (
                          <div key={i} className="group relative bg-brand-accent-bg/20 p-5 rounded-2xl border border-blue-50/50 hover:bg-white hover:shadow-md transition-all">
                            <div className="flex items-center justify-between mb-3">
                              <span className="text-[10px] font-bold text-brand-primary bg-brand-accent-bg px-2 py-0.5 rounded">Quick Recall</span>
                              <span className="text-[9px] text-brand-text-sub font-mono">
                                {qa.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                              </span>
                            </div>
                            <h4 className="text-sm font-bold text-brand-text-main mb-3 leading-tight border-b border-brand-border pb-2">"{qa.question}"</h4>
                            <div className="text-[13px] text-brand-text-sub leading-relaxed font-medium whitespace-pre-wrap">{qa.answer}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </main>

      {/* Footer deleted as buttons moved to header */}
    </div>
  );
}
