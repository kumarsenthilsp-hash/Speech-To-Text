import { useState, useEffect, useCallback, useRef } from 'react';
import { processMeetingTranscript, MeetingSummary, UserProfile, profileUserVoice, detectAndAnswerQuestions, refineTranscriptChunk } from '../lib/gemini';

// Type definitions for Web Speech API
interface SpeechRecognitionEvent extends Event {
  results: SpeechRecognitionResultList;
  resultIndex: number;
}

interface SpeechRecognitionResultList {
  readonly length: number;
  item(index: number): SpeechRecognitionResult;
  [index: number]: SpeechRecognitionResult;
}

interface SpeechRecognitionResult {
  readonly length: number;
  item(index: number): SpeechRecognitionAlternative;
  [index: number]: SpeechRecognitionAlternative;
  isFinal: boolean;
}

interface SpeechRecognitionAlternative {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionErrorEvent extends Event {
  error: string;
  message: string;
}

interface SpeechRecognition extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  abort(): void;
  onstart: () => void;
  onresult: (event: SpeechRecognitionEvent) => void;
  onerror: (event: SpeechRecognitionErrorEvent) => void;
  onend: () => void;
}

declare global {
  interface Window {
    SpeechRecognition: {
      new (): SpeechRecognition;
    };
    webkitSpeechRecognition: {
      new (): SpeechRecognition;
    };
  }
}

export type ConnectionStatus = 'idle' | 'linking' | 'active' | 'retrying' | 'error';

export function useMeetingProcessor() {
  const [isRecording, setIsRecording] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('idle');
  const [transcript, setTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [summary, setSummary] = useState<MeetingSummary | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [flashAnswer, setFlashAnswer] = useState<{ question: string; answer: string } | null>(null);
  const [qaHistory, setQaHistory] = useState<{ question: string; answer: string; timestamp: Date }[]>([]);
  const [priorContext, setPriorContext] = useState('');
  const [excludeSelf, setExcludeSelf] = useState(false);
  const [useGoogle, setUseGoogle] = useState(true);
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const instanceIdRef = useRef(0);
  const shouldBeRecordingRef = useRef(false);
  const retryCountRef = useRef(0);
  const lastAnalyzedTranscriptRef = useRef('');
  const lastRefinedLengthRef = useRef(0);
  const watchdogRef = useRef<NodeJS.Timeout | null>(null);
  const MAX_RETRIES = 12;

  // Aggressive singleton management to prevent browser exhaustion
  const cleanupRecognition = useCallback(() => {
    if (watchdogRef.current) {
      clearTimeout(watchdogRef.current);
      watchdogRef.current = null;
    }
    if (recognitionRef.current) {
      const rec = recognitionRef.current;
      // Detach all listeners to prevent zombie callbacks
      rec.onstart = () => {};
      rec.onresult = () => {};
      rec.onerror = () => {};
      rec.onend = () => {};
      try {
        rec.abort(); 
      } catch (e) {}
      recognitionRef.current = null;
    }
  }, []);

  const resetConnection = useCallback(() => {
    cleanupRecognition();
    setConnectionStatus('linking');
    // Cooldown period before restarting audio hardware
    setTimeout(() => {
      if (shouldBeRecordingRef.current) initAndStart();
    }, 400);
  }, [cleanupRecognition]);

  const startWatchdog = useCallback(() => {
    if (watchdogRef.current) clearTimeout(watchdogRef.current);
    watchdogRef.current = setTimeout(() => {
      if (shouldBeRecordingRef.current) {
        console.warn("Watchdog triggered: Silent drop detected. Performing singleton reset...");
        resetConnection();
      }
    }, 20000); // 20s for more headroom
  }, [resetConnection]);

  const initRecognition = useCallback(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return null;

    const currentId = ++instanceIdRef.current;
    cleanupRecognition();

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'en-US';

    recognition.onstart = () => {
      if (currentId !== instanceIdRef.current) return;
      setConnectionStatus('active');
      retryCountRef.current = 0;
      startWatchdog();
    };

    recognition.onresult = (event: SpeechRecognitionEvent) => {
      if (currentId !== instanceIdRef.current) return;
      startWatchdog(); 
      let interim = '';
      let final = '';

      for (let i = event.resultIndex; i < event.results.length; ++i) {
        const result = event.results[i][0];
        // Only suppress if confidence is explicitly reported as very low
        if (result.confidence !== undefined && result.confidence > 0 && result.confidence < 0.05) {
          continue;
        }

        if (event.results[i].isFinal) {
          final += event.results[i][0].transcript;
        } else {
          interim += event.results[i][0].transcript;
        }
      }

      const stripFillers = (text: string) => {
        return text.replace(/\b(um|uh|like|so|basically|actually|you know)\b/gi, '').replace(/\s+/g, ' ').trim();
      };
      
      const cleanedFinal = stripFillers(final);
      const cleanedInterim = stripFillers(interim);

      if (cleanedFinal) {
        setTranscript(prev => {
          const combined = prev + (prev.endsWith(' ') || !prev ? '' : ' ') + cleanedFinal;
          // Reduced cap for faster memory handling on low-end devices
          return combined.length > 40000 ? combined.slice(-30000) : combined;
        });
      }
      setInterimTranscript(cleanedInterim);
      retryCountRef.current = 0;
    };

    recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
      if (currentId !== instanceIdRef.current) return;
      console.warn('Speech recognition status update:', event.error);
      
      // 'no-speech' is a common timeout, we handle it with a silent, zero-delay restart
      if (event.error === 'no-speech') {
        // Just flag it so onend knows it's a silent cycle
        setConnectionStatus('active'); 
        return; 
      }

      if (event.error === 'network') {
        setConnectionStatus('retrying');
        // Network failures require a hardware reset to clear the browser's audio buffer
        resetConnection();
      }

      const fatalErrors = ['not-allowed', 'service-not-allowed', 'audio-capture', 'bad-grammar'];
      if (fatalErrors.includes(event.error)) {
        shouldBeRecordingRef.current = false;
        setIsRecording(false);
        setConnectionStatus('error');
      }
    };

    recognition.onend = () => {
      if (currentId !== instanceIdRef.current) return;
      
      if (shouldBeRecordingRef.current) {
        // If it ended due to network/others, use backoff. 
        // If it ended due to no-speech, use zero delay for seamlessness.
        const isNetworkFailure = connectionStatus === 'retrying';
        const delay = isNetworkFailure 
          ? Math.min(1000 * Math.pow(1.5, retryCountRef.current), 7000) 
          : 50; // Near-instant restart for timeouts

        if (isNetworkFailure) retryCountRef.current++;
        
        console.log(`Restarting speech engine (Mode: ${isNetworkFailure ? 'Recovery' : 'Cycle'})...`);
        
        setTimeout(() => {
          if (shouldBeRecordingRef.current) initAndStart();
        }, delay);
      } else {
        setIsRecording(false);
        if (!shouldBeRecordingRef.current) setConnectionStatus('idle');
      }
    };

    return recognition;
  }, [connectionStatus, startWatchdog, cleanupRecognition]);

  const initAndStart = useCallback(() => {
    const recognition = initRecognition();
    if (recognition) {
      try {
        recognition.start();
        recognitionRef.current = recognition;
        setIsRecording(true);
      } catch (e) {
        console.error('Failed to initiate speech recognition:', e);
        setConnectionStatus('error');
        setIsRecording(false);
      }
    }
  }, [initRecognition]);

  const startRecording = useCallback(() => {
    shouldBeRecordingRef.current = true;
    retryCountRef.current = 0;
    setConnectionStatus('linking');
    initAndStart();
  }, [initAndStart]);

  const stopRecording = useCallback(() => {
    shouldBeRecordingRef.current = false;
    if (watchdogRef.current) clearTimeout(watchdogRef.current);
    if (recognitionRef.current) {
      recognitionRef.current.abort();
    }
    setIsRecording(false);
  }, []);

  useEffect(() => {
    return () => {
      if (watchdogRef.current) clearTimeout(watchdogRef.current);
      if (recognitionRef.current) {
        recognitionRef.current.abort();
      }
    };
  }, []);

  const isRefiningRef = useRef(false);
  const isAnalyzingQARef = useRef(false);

  // Periodic LLM Refinement for finalized text
  useEffect(() => {
    if (!isRecording || transcript.length - lastRefinedLengthRef.current < 250 || isRefiningRef.current) return;
    
    const refine = async () => {
      if (isRefiningRef.current) return;
      isRefiningRef.current = true;

      const currentTranscript = transcript;
      const startIdx = lastRefinedLengthRef.current;
      // Faster buffer: skip only the last 80 chars
      const endIdx = currentTranscript.length - 80; 
      
      if (endIdx <= startIdx + 50) {
        isRefiningRef.current = false;
        return;
      }

      const unrefinedChunk = currentTranscript.slice(startIdx, endIdx);
      
      try {
        const refined = await refineTranscriptChunk(
          unrefinedChunk, 
          currentTranscript.slice(0, startIdx), 
          priorContext,
          excludeSelf ? userProfile || undefined : undefined,
          useGoogle
        );
        if (refined && refined !== unrefinedChunk) {
          setTranscript(prev => {
            if (prev.length < endIdx) return prev; 
            const head = prev.slice(0, startIdx);
            const tail = prev.slice(endIdx);
            return head + refined + tail;
          });
          lastRefinedLengthRef.current = startIdx + refined.length;
        } else {
          lastRefinedLengthRef.current = endIdx;
        }
      } catch (e) {
        console.warn("Refining skip", e);
      } finally {
        isRefiningRef.current = false;
      }
    };

    const timer = setTimeout(refine, 5000); // 5s interval for Gemini Live-like speed
    return () => clearTimeout(timer);
  }, [transcript, isRecording, priorContext]);

  // Real-time question detection
  useEffect(() => {
    if (!isRecording || transcript.length < 20 || isAnalyzingQARef.current) return;
    
    const transcriptDelta = transcript.slice(lastAnalyzedTranscriptRef.current.length).toLowerCase();
    
    // Low latency trigger: check if any new text or a question mark exists
    if (transcriptDelta.length < 10 && !transcriptDelta.includes('?')) return;

    const isInterrogative = /\b(what|how|why|can|when|where|who|tell me|explain|could you|define|versus|vs|solid|design pattern|nuget|entity)\b/i.test(transcriptDelta);
    const hasQuestionMark = transcriptDelta.includes('?');

    if (hasQuestionMark || isInterrogative) {
      isAnalyzingQARef.current = true;
      const recentChunk = transcript.slice(Math.max(0, transcript.length - 600));
      const fullContext = transcript;
      
      const analyze = async () => {
        try {
          const stream = await detectAndAnswerQuestions(
            recentChunk, 
            fullContext, 
            priorContext, 
            excludeSelf ? userProfile || undefined : undefined,
            useGoogle
          );
          if (stream) {
            let fullText = "";
            let question = recentChunk.split('?')[0] + '?'; // Fast guess for the question headline
            
            for await (const chunk of stream) {
              const chunkText = chunk.text;
              if (chunkText.includes("---NO_QUESTION---")) {
                isAnalyzingQARef.current = false;
                return;
              }
              fullText += chunkText;
              
              // Incrementally update the UI for 0-latency feeling
              setFlashAnswer({ question, answer: fullText });
            }

            // Once finished, commit to history
            if (fullText) {
              setQaHistory(prev => [{ question, answer: fullText, timestamp: new Date() }, ...prev].slice(0, 50));
              // Wipe off flash answer after 15 seconds as requested
              setTimeout(() => setFlashAnswer(null), 15000); 
            }
          }
        } catch (e) {
          console.error("Q&A analyze error", e);
        } finally {
          isAnalyzingQARef.current = false;
          lastAnalyzedTranscriptRef.current = transcript;
        }
      };
      
      analyze();
    }
  }, [transcript, isRecording, priorContext]);

  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isProfiling, setIsProfiling] = useState(false);

  const uploadVoiceSample = useCallback(async (file: File) => {
    setIsProfiling(true);
    try {
      const reader = new FileReader();
      reader.onload = async () => {
        const base64 = (reader.result as string).split(',')[1];
        const profile = await profileUserVoice(base64, file.type);
        setUserProfile(profile);
      };
      reader.readAsDataURL(file);
    } catch (error) {
      console.error('Error profiling voice', error);
      alert("Failed to analyze voice sample. Please try again.");
    } finally {
      setIsProfiling(false);
    }
  }, []);

  const processMeeting = useCallback(async () => {
    if (!transcript) return;
    setIsProcessing(true);
    try {
      const result = await processMeetingTranscript(transcript, userProfile || undefined, priorContext);
      setSummary(result);
    } catch (error) {
      console.error('Error processing meeting', error);
    } finally {
      setIsProcessing(false);
    }
  }, [transcript, userProfile]);

  return {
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
    resetSpeechEngine: resetConnection,
    priorContext,
    setPriorContext,
    processMeeting,
    uploadVoiceSample
  };
}
