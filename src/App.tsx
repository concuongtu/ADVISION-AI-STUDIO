/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { GoogleGenAI } from "@google/genai";
import { 
  Sparkles, 
  Image as ImageIcon, 
  Video as VideoIcon,
  Send, 
  Loader2, 
  CheckCircle2, 
  ArrowRight, 
  RefreshCw, 
  Download, 
  Layout, 
  Upload, 
  X, 
  Plus,
  Key
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

// Initialize Gemini for standard models
const getGenAI = () => new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || '' });

type PipelineStep = 'idle' | 'optimizing' | 'generating' | 'completed' | 'error';
type AppMode = 'banner' | 'video';

// Extend window for AI Studio API
declare global {
  interface Window {
    aistudio: {
      hasSelectedApiKey: () => Promise<boolean>;
      openSelectKey: () => Promise<void>;
    };
  }
}

export default function App() {
  const [mode, setMode] = useState<AppMode>('banner');
  const [adContent, setAdContent] = useState('');
  const [referenceImage, setReferenceImage] = useState<string | null>(null);
  const [optimizedPrompt, setOptimizedPrompt] = useState('');
  const [generatedImageUrl, setGeneratedImageUrl] = useState('');
  const [generatedVideoUrl, setGeneratedVideoUrl] = useState('');
  const [status, setStatus] = useState<PipelineStep>('idle');
  const [error, setError] = useState('');
  const [hasApiKey, setHasApiKey] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const checkKey = async () => {
      if (window.aistudio) {
        const selected = await window.aistudio.hasSelectedApiKey();
        setHasApiKey(selected);
      }
    };
    checkKey();
  }, []);

  const handleSelectKey = async () => {
    if (window.aistudio) {
      await window.aistudio.openSelectKey();
      setHasApiKey(true);
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setReferenceImage(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const runPipeline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adContent.trim()) return;

    if (mode === 'video' && !hasApiKey) {
      setError('Please select a paid API key to generate videos.');
      return;
    }

    setStatus('optimizing');
    setError('');
    
    try {
      // Step 1: Optimize Prompt using Gemini Pro
      const proModel = "gemini-3.1-pro-preview";
      const promptOptimizerInstruction = `
        You are a world-class AI Prompt Engineer for ${mode === 'banner' ? 'image' : 'video'} generation.
        Your task is to take a simple advertisement description ${referenceImage ? 'and a reference image' : ''} and transform it into a highly detailed, 
        visually descriptive prompt for an AI ${mode === 'banner' ? 'image' : 'video'} generation model.
        
        Rules:
        - Focus on lighting, composition, style (e.g., cinematic, minimalist, hyper-realistic), and mood.
        - Describe the product or subject in detail.
        - Specify the background and environment.
        ${mode === 'video' ? '- For video, describe the motion, camera movement, and temporal evolution.' : ''}
        ${referenceImage ? '- Analyze the reference image and incorporate its style, color palette, or composition into the new prompt while following the ad description.' : ''}
        - Output ONLY the optimized prompt text. No explanations.
        
        Ad Content: "${adContent}"
      `;

      const parts: any[] = [{ text: promptOptimizerInstruction }];
      if (referenceImage) {
        parts.push({
          inlineData: {
            data: referenceImage.split(',')[1],
            mimeType: "image/png"
          }
        });
      }

      const optimizationResponse = await getGenAI().models.generateContent({
        model: proModel,
        contents: [{ role: 'user', parts }],
      });

      const refinedPrompt = optimizationResponse.text || '';
      setOptimizedPrompt(refinedPrompt);

      // Step 2: Generate Content
      setStatus('generating');
      
      if (mode === 'banner') {
        const genParts: any[] = [{ text: refinedPrompt }];
        if (referenceImage) {
          genParts.push({
            inlineData: {
              data: referenceImage.split(',')[1],
              mimeType: "image/png"
            }
          });
        }

        const imageResponse = await getGenAI().models.generateContent({
          model: 'gemini-2.5-flash-image',
          contents: {
            parts: genParts,
          },
          config: {
            imageConfig: {
              aspectRatio: "16:9",
            }
          }
        });

        let imageUrl = '';
        for (const part of imageResponse.candidates?.[0]?.content?.parts || []) {
          if (part.inlineData) {
            imageUrl = `data:image/png;base64,${part.inlineData.data}`;
            break;
          }
        }

        if (!imageUrl) throw new Error("Failed to generate image data.");
        setGeneratedImageUrl(imageUrl);
      } else {
        // Video Generation with Veo
        // Create a new instance to ensure it uses the latest API key
        const veoAI = new GoogleGenAI({ apiKey: process.env.API_KEY || process.env.GEMINI_API_KEY });
        
        let operation = await veoAI.models.generateVideos({
          model: 'veo-3.1-fast-generate-preview',
          prompt: refinedPrompt,
          image: referenceImage ? {
            imageBytes: referenceImage.split(',')[1],
            mimeType: 'image/png'
          } : undefined,
          config: {
            numberOfVideos: 1,
            resolution: '720p',
            aspectRatio: '16:9'
          }
        });

        // Poll for completion
        while (!operation.done) {
          await new Promise(resolve => setTimeout(resolve, 5000));
          try {
            operation = await veoAI.operations.getVideosOperation({ operation: operation });
          } catch (pollErr: any) {
            if (pollErr.message?.includes("Requested entity was not found")) {
              setHasApiKey(false);
              throw new Error("API Key session expired. Please select your key again.");
            }
            throw pollErr;
          }
        }

        const downloadLink = operation.response?.generatedVideos?.[0]?.video?.uri;
        if (!downloadLink) throw new Error("Failed to generate video.");

        // Fetch video with API key
        const videoResponse = await fetch(downloadLink, {
          method: 'GET',
          headers: {
            'x-goog-api-key': process.env.API_KEY || process.env.GEMINI_API_KEY || '',
          },
        });
        
        if (!videoResponse.ok) throw new Error("Failed to download generated video.");
        
        const videoBlob = await videoResponse.blob();
        const videoUrl = URL.createObjectURL(videoBlob);
        setGeneratedVideoUrl(videoUrl);
      }

      setStatus('completed');
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'An unexpected error occurred during the pipeline.');
      setStatus('error');
    }
  };

  const reset = () => {
    setAdContent('');
    setReferenceImage(null);
    setOptimizedPrompt('');
    setGeneratedImageUrl('');
    setGeneratedVideoUrl('');
    setStatus('idle');
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white selection:bg-emerald-500/30">
      {/* Background Decorative Elements */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <div className="absolute -top-[10%] -left-[10%] w-[40%] h-[40%] bg-emerald-500/10 blur-[120px] rounded-full animate-pulse-slow" />
        <div className="absolute -bottom-[10%] -right-[10%] w-[40%] h-[40%] bg-blue-500/10 blur-[120px] rounded-full animate-pulse-slow" />
      </div>

      <main className="relative z-10 max-w-6xl mx-auto px-6 py-12">
        {/* Header */}
        <header className="mb-12 text-center">
          <motion.div 
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/5 border border-white/10 mb-4"
          >
            <Sparkles className="w-4 h-4 text-emerald-400" />
            <span className="text-xs font-medium uppercase tracking-widest text-emerald-400">Ứng dụng AI</span>
          </motion.div>
          <motion.h1 
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="text-5xl md:text-7xl font-bold tracking-tighter mb-4"
          >
            Tạo ảnh video bằng <span className="gradient-text">AI</span>
          </motion.h1>
          <motion.p 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.2 }}
            className="text-gray-400 max-w-xl mx-auto text-lg"
          >
            Biến ý tưởng quảng cáo của bạn thành hình ảnh và video chất lượng cao chỉ với một vài dòng mô tả. Tạo nội dung hấp dẫn, thu hút khách hàng và nổi bật trên thị trường cạnh tranh ngày nay.
          </motion.p>
        </header>

        {/* Mode Selector */}
        <div className="flex justify-center mb-12">
          <div className="glass p-1 rounded-2xl flex gap-1">
            <button
              onClick={() => setMode('banner')}
              className={`px-6 py-2 rounded-xl text-sm font-bold flex items-center gap-2 transition-all ${mode === 'banner' ? 'bg-white text-black' : 'text-gray-400 hover:text-white'}`}
            >
              <ImageIcon className="w-4 h-4" />
              Banner
            </button>
            <button
              onClick={() => setMode('video')}
              className={`px-6 py-2 rounded-xl text-sm font-bold flex items-center gap-2 transition-all ${mode === 'video' ? 'bg-white text-black' : 'text-gray-400 hover:text-white'}`}
            >
              <VideoIcon className="w-4 h-4" />
              Video
            </button>
          </div>
        </div>

        <div className="grid lg:grid-cols-12 gap-8 items-start">
          {/* Left Column: Input & Pipeline Status */}
          <div className="lg:col-span-5 space-y-6">
            <motion.div 
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              className="glass p-8 rounded-3xl"
            >
              <form onSubmit={runPipeline} className="space-y-6">
                {mode === 'video' && !hasApiKey && (
                  <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-400 text-sm flex flex-col gap-3">
                    <p className="flex items-center gap-2">
                      <Key className="w-4 h-4" />
                      Video generation requires a paid API key.
                    </p>
                    <button
                      type="button"
                      onClick={handleSelectKey}
                      className="w-full py-2 bg-amber-500 text-black font-bold rounded-xl text-xs hover:bg-amber-400 transition-colors"
                    >
                      Select API Key
                    </button>
                    <a 
                      href="https://ai.google.dev/gemini-api/docs/billing" 
                      target="_blank" 
                      rel="noopener noreferrer"
                      className="text-[10px] underline text-center opacity-70"
                    >
                      Learn about billing
                    </a>
                  </div>
                )}

                {/* Reference Image Upload */}
                <div>
                  <label className="block text-sm font-medium text-gray-400 mb-3 uppercase tracking-wider">
                    {mode === 'banner' ? 'Reference Image' : 'Starting Frame'} (Optional)
                  </label>
                  <div className="flex gap-4">
                    <input 
                      type="file" 
                      ref={fileInputRef}
                      onChange={handleImageUpload}
                      accept="image/*"
                      className="hidden"
                    />
                    {!referenceImage ? (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full h-32 border-2 border-dashed border-white/10 rounded-2xl flex flex-col items-center justify-center gap-2 text-gray-500 hover:border-emerald-500/50 hover:text-emerald-400 transition-all bg-white/5"
                      >
                        <Plus className="w-6 h-6" />
                        <span className="text-xs font-medium">Add Image</span>
                      </button>
                    ) : (
                      <div className="relative w-full h-32 rounded-2xl overflow-hidden group">
                        <img 
                          src={referenceImage} 
                          alt="Reference" 
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <button
                            type="button"
                            onClick={() => setReferenceImage(null)}
                            className="p-2 rounded-full bg-red-500 text-white hover:scale-110 transition-transform"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-400 mb-2 uppercase tracking-wider">
                    Ad Concept
                  </label>
                  <textarea
                    value={adContent}
                    onChange={(e) => setAdContent(e.target.value)}
                    placeholder={mode === 'banner' ? "e.g., A luxury watch for professional divers..." : "e.g., A slow cinematic pan over a futuristic city..."}
                    className="w-full h-32 bg-black/40 border border-white/10 rounded-2xl p-4 text-white placeholder:text-gray-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 transition-all resize-none"
                    disabled={status !== 'idle' && status !== 'completed' && status !== 'error'}
                  />
                </div>

                <button
                  type="submit"
                  disabled={!adContent.trim() || (status !== 'idle' && status !== 'completed' && status !== 'error') || (mode === 'video' && !hasApiKey)}
                  className="w-full py-4 rounded-2xl bg-white text-black font-bold flex items-center justify-center gap-2 hover:bg-emerald-400 transition-colors disabled:opacity-50 disabled:cursor-not-allowed group"
                >
                  {status === 'idle' || status === 'completed' || status === 'error' ? (
                    <>
                      Generate {mode === 'banner' ? 'Banner' : 'Video'}
                      <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
                    </>
                  ) : (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      Processing...
                    </>
                  )}
                </button>
              </form>
            </motion.div>

            {/* Pipeline Steps Visualization */}
            <div className="space-y-3">
              <PipelineStepItem 
                icon={<Layout className="w-4 h-4" />}
                label="Input & Context Received"
                isActive={status !== 'idle'}
                isCompleted={status !== 'idle'}
              />
              <PipelineStepItem 
                icon={<Sparkles className="w-4 h-4" />}
                label="Gemini Pro: Prompt Engineering"
                isActive={status === 'optimizing'}
                isCompleted={status === 'generating' || status === 'completed'}
              />
              <PipelineStepItem 
                icon={mode === 'banner' ? <ImageIcon className="w-4 h-4" /> : <VideoIcon className="w-4 h-4" />}
                label={mode === 'banner' ? "Gemini Image: Synthesis" : "Veo Video: Synthesis"}
                isActive={status === 'generating'}
                isCompleted={status === 'completed'}
              />
              <PipelineStepItem 
                icon={<CheckCircle2 className="w-4 h-4" />}
                label="Final Asset Ready"
                isActive={status === 'completed'}
                isCompleted={status === 'completed'}
              />
            </div>

            {error && (
              <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="p-4 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm"
              >
                {error}
              </motion.div>
            )}
          </div>

          {/* Right Column: Results */}
          <div className="lg:col-span-7">
            <AnimatePresence mode="wait">
              {status === 'idle' ? (
                <motion.div 
                  key="empty"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="h-[500px] border-2 border-dashed border-white/5 rounded-3xl flex flex-col items-center justify-center text-gray-600"
                >
                  <div className="w-16 h-16 rounded-full bg-white/5 flex items-center justify-center mb-4">
                    {mode === 'banner' ? <ImageIcon className="w-8 h-8" /> : <VideoIcon className="w-8 h-8" />}
                  </div>
                  <p>Your {mode === 'banner' ? 'banner' : 'video'} will appear here</p>
                </motion.div>
              ) : (
                <motion.div 
                  key="results"
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="space-y-6"
                >
                  {/* Optimized Prompt Preview */}
                  {optimizedPrompt && (
                    <div className="glass p-6 rounded-3xl">
                      <div className="flex items-center justify-between mb-3">
                        <span className="text-xs font-bold uppercase tracking-widest text-emerald-400 flex items-center gap-2">
                          <Sparkles className="w-3 h-3" />
                          Engineered Prompt
                        </span>
                      </div>
                      <p className="text-sm text-gray-300 italic leading-relaxed">
                        "{optimizedPrompt}"
                      </p>
                    </div>
                  )}

                  {/* Asset Display */}
                  <div className="relative group">
                    <div className="aspect-video rounded-3xl overflow-hidden glass border border-white/10">
                      {status === 'generating' || status === 'optimizing' ? (
                        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/20">
                          <Loader2 className="w-12 h-12 text-emerald-400 animate-spin mb-4" />
                          <p className="text-emerald-400 font-medium animate-pulse">
                            {status === 'optimizing' ? 'Engineering Prompt...' : mode === 'banner' ? 'Painting Banner...' : 'Synthesizing Video...'}
                          </p>
                          {mode === 'video' && status === 'generating' && (
                            <p className="text-[10px] text-gray-500 mt-2">This may take a minute or two</p>
                          )}
                        </div>
                      ) : mode === 'banner' && generatedImageUrl ? (
                        <img 
                          src={generatedImageUrl} 
                          alt="Generated Banner" 
                          className="w-full h-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                      ) : mode === 'video' && generatedVideoUrl ? (
                        <video 
                          src={generatedVideoUrl} 
                          controls 
                          autoPlay 
                          loop 
                          className="w-full h-full object-cover"
                        />
                      ) : null}
                    </div>

                    {status === 'completed' && (
                      <div className="absolute top-4 right-4 flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button 
                          onClick={() => {
                            const link = document.createElement('a');
                            link.href = mode === 'banner' ? generatedImageUrl : generatedVideoUrl;
                            link.download = mode === 'banner' ? 'advision-banner.png' : 'advision-video.mp4';
                            link.click();
                          }}
                          className="p-3 rounded-xl bg-black/60 backdrop-blur-md border border-white/20 hover:bg-white hover:text-black transition-all"
                        >
                          <Download className="w-5 h-5" />
                        </button>
                        <button 
                          onClick={reset}
                          className="p-3 rounded-xl bg-black/60 backdrop-blur-md border border-white/20 hover:bg-white hover:text-black transition-all"
                        >
                          <RefreshCw className="w-5 h-5" />
                        </button>
                      </div>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="max-w-6xl mx-auto px-6 py-12 border-t border-white/5 text-center text-gray-600 text-sm">
        <p>© 2024 Tạo ảnh video AI • Gemini & Veo AI</p>
      </footer>
    </div>
  );
}

function PipelineStepItem({ icon, label, isActive, isCompleted }: { 
  icon: React.ReactNode, 
  label: string, 
  isActive: boolean, 
  isCompleted: boolean 
}) {
  return (
    <div className={`flex items-center gap-4 p-4 rounded-2xl transition-all ${
      isActive ? 'bg-emerald-500/10 border border-emerald-500/20' : 
      isCompleted ? 'opacity-50' : 'opacity-30'
    }`}>
      <div className={`w-8 h-8 rounded-full flex items-center justify-center ${
        isActive ? 'bg-emerald-500 text-black' : 
        isCompleted ? 'bg-emerald-500/20 text-emerald-400' : 'bg-white/5 text-gray-400'
      }`}>
        {isCompleted && !isActive ? <CheckCircle2 className="w-4 h-4" /> : icon}
      </div>
      <span className={`text-sm font-medium ${isActive ? 'text-white' : 'text-gray-400'}`}>
        {label}
      </span>
      {isActive && (
        <div className="ml-auto">
          <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
        </div>
      )}
    </div>
  );
}
