import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Headphones,
  Mic,
  MicOff,
  Volume2,
  Square,
  Eye,
  EyeOff,
  CheckCircle2,
  XCircle,
  RotateCcw,
  ChevronRight,
  Turtle,
} from 'lucide-react';
import type { GradeLevel } from '../types/exam';
import {
  ENGLISH_ACCENT_OPTIONS,
  EnglishAccent,
  PronunciationCheckResult,
  SLOW_PACED_RATE,
  SPEECH_RATE_OPTIONS,
  SpeechRateOption,
  evaluatePronunciationMatch,
  getEnglishAccentShortLabel,
  getSpeechRateCaption,
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  loadEnglishSpeechPrefs,
  saveEnglishSpeechPrefs,
  speakEnglishText,
  startEnglishPronunciationCapture,
  stopEnglishSpeech,
} from '../lib/englishSpeech';
import { ExplanationModeBox } from './ExplanationModeBox';

interface ListeningItem {
  id: string;
  grade: GradeLevel;
  title: string;
  situation: string;
  audioScript: string;
  question: string;
  choices: [string, string, string, string];
  correctIndex: number;
  explanationTh: string;
  keyVocab: string;
}

interface PronunciationItem {
  id: string;
  grade: GradeLevel;
  focusWord: string;
  phonetic: string;
  thaiHint: string;
  meaningTh: string;
  sentence: string;
}

const LISTENING_BANK: ListeningItem[] = [
  // ป.4
  {
    id: 'lis-p4-1',
    grade: 'P4',
    title: 'School Library Announcement',
    situation: 'ประกาศในห้องสมุดโรงเรียน',
    audioScript:
      'Good morning, students. The school library will close at four o’clock today. Please return your storybooks to the front desk before three thirty.',
    question: 'When should students return their storybooks?',
    choices: ['Before 3:30', 'At 4:30', 'Tomorrow morning', 'During lunch'],
    correctIndex: 0,
    explanationTh:
      'ประกาศแจ้งว่า "Please return your storybooks to the front desk before three thirty." (กรุณาคืนหนังสือนิทานก่อนเวลา 15:30 น.)',
    keyVocab: 'return = คืน, front desk = เคาน์เตอร์ด้านหน้า',
  },
  {
    id: 'lis-p4-2',
    grade: 'P4',
    title: 'At the Fruit Shop',
    situation: 'บทสนทนาที่ร้านขายผลไม้',
    audioScript:
      'Seller: Hello! How can I help you today? Boy: I would like two kilos of sweet mangoes and one watermelon, please. Seller: Sure, that will be one hundred and twenty baht.',
    question: 'What does the boy buy?',
    choices: [
      'Two apples and one melon',
      'Two kilos of mangoes and one watermelon',
      'One kilo of bananas',
      'Three pineapples',
    ],
    correctIndex: 1,
    explanationTh:
      'เด็กชายพูดว่า "I would like two kilos of sweet mangoes and one watermelon, please."',
    keyVocab: 'watermelon = แตงโม, kilos = กิโลกรัม',
  },
  {
    id: 'lis-p4-3',
    grade: 'P4',
    title: 'Weekend Weather Forecast',
    situation: 'พยากรณ์อากาศวันเสาร์',
    audioScript:
      'Here is Saturday’s weather. It will be sunny in the morning, but heavy rain will start in the afternoon. Do not forget to carry an umbrella!',
    question: 'What should people bring on Saturday afternoon?',
    choices: ['Sunglasses', 'An umbrella', 'A winter coat', 'A swimsuit'],
    correctIndex: 1,
    explanationTh:
      'ตอนบ่ายจะมีฝนตกหนัก (heavy rain in the afternoon) ผู้ประกาศจึงเตือนว่า "Do not forget to carry an umbrella!"',
    keyVocab: 'heavy rain = ฝนตกหนัก, carry = พกพา',
  },
  {
    id: 'lis-p4-4',
    grade: 'P4',
    title: 'After-School Hobby',
    situation: 'คุยเรื่องงานอดิเรกหลังเลิกเรียน',
    audioScript:
      'Girl: Hi Mint, do you play badminton on Fridays? Mint: No, I have piano lessons on Fridays. I usually play badminton with my brother on Sundays.',
    question: 'What does Mint do on Fridays?',
    choices: [
      'She plays badminton.',
      'She goes swimming.',
      'She has piano lessons.',
      'She visits her cousin.',
    ],
    correctIndex: 2,
    explanationTh:
      'มิ้นท์ตอบชัดเจนว่า "I have piano lessons on Fridays." ส่วนแบดมินตันเล่นวันอาทิตย์',
    keyVocab: 'usually = โดยปกติ, lessons = คาบเรียน',
  },
  // ป.5
  {
    id: 'lis-p5-1',
    grade: 'P5',
    title: 'Science Museum Field Trip',
    situation: 'ประกาศนัดหมายทัศนศึกษาพิพิธภัณฑ์วิทยาศาสตร์',
    audioScript:
      'Attention Grade Five students. Our bus to the Science Museum leaves at eight fifteen sharp from Gate Two. Remember to wear your student ID card and bring a notebook.',
    question: 'Where will the bus depart from?',
    choices: ['Gate One', 'Gate Two', 'The main hall', 'The sports field'],
    correctIndex: 1,
    explanationTh:
      'ครูประกาศว่า "Our bus to the Science Museum leaves at eight fifteen sharp from Gate Two."',
    keyVocab: 'depart / leave = ออกเดินทาง, sharp = ตรงเวลาเป๊ะ',
  },
  {
    id: 'lis-p5-2',
    grade: 'P5',
    title: 'Giving Directions to the Post Office',
    situation: 'การบอกทางไปที่ทำการไปรษณีย์',
    audioScript:
      'Tourist: Excuse me, how can I get to the post office? Student: Walk straight along Maple Street for two blocks, then turn left at the bakery. The post office is right next to the bank.',
    question: 'Where is the post office located?',
    choices: [
      'Opposite the school',
      'Next to the bank',
      'Behind the park',
      'Across from the hospital',
    ],
    correctIndex: 1,
    explanationTh:
      'ประโยคท้ายระบุว่า "The post office is right next to the bank." (อยู่ติดกับธนาคารพอดี)',
    keyVocab: 'walk straight = เดินตรงไป, right next to = ติดกันพอดี',
  },
  {
    id: 'lis-p5-3',
    grade: 'P5',
    title: 'Healthy Lunch Advice',
    situation: 'คำแนะนำโภชนาการจากพยาบาลโรงเรียน',
    audioScript:
      'Drinking plenty of plain water helps your brain stay focused during afternoon classes. Try replacing sugary soda with fresh fruit or low-fat milk.',
    question: 'According to the nurse, what helps students stay focused in the afternoon?',
    choices: [
      'Drinking sugary soda',
      'Skipping breakfast',
      'Drinking plenty of plain water',
      'Eating candy before class',
    ],
    correctIndex: 2,
    explanationTh:
      'พยาบาลแนะนำว่า "Drinking plenty of plain water helps your brain stay focused during afternoon classes."',
    keyVocab: 'plain water = น้ำเปล่า, stay focused = มีสมาธิ',
  },
  {
    id: 'lis-p5-4',
    grade: 'P5',
    title: 'School Recycling Contest',
    situation: 'โครงการประกวดรีไซเคิลของโรงเรียน',
    audioScript:
      'This month our school is holding a plastic bottle recycling contest. Every class that collects more than two hundred clean bottles will earn extra library books.',
    question: 'What prize will a winning class receive?',
    choices: [
      'A free pizza party',
      'Extra library books',
      'New sports jerseys',
      'Movie tickets',
    ],
    correctIndex: 1,
    explanationTh:
      'ห้องเรียนที่เก็บขวดพลาสติกสะอาดได้มากกว่า 200 ขวดจะได้รับ "extra library books" (หนังสือห้องสมุดเพิ่มเติม)',
    keyVocab: 'collect = รวบรวม, earn = ได้รับรางวัล/ผลตอบแทน',
  },
  // ป.6
  {
    id: 'lis-p6-1',
    grade: 'P6',
    title: 'Train Platform Change',
    situation: 'ประกาศเปลี่ยนชานชาลาสถานีรถไฟ',
    audioScript:
      'May I have your attention, please. The nine forty-five express train to Chiang Mai has been moved from Platform Three to Platform Five due to routine track inspection.',
    question: 'Why was the express train moved to Platform Five?',
    choices: [
      'Because of a thunderstorm',
      'Because of routine track inspection',
      'Because the train was canceled',
      'Because there were too many passengers',
    ],
    correctIndex: 1,
    explanationTh:
      'ประกาศใช้โครงสร้าง due to (เนื่องจาก): "due to routine track inspection" (เนื่องจากการตรวจสภาพรางตามรอบปกติ)',
    keyVocab: 'due to = เนื่องจาก, routine inspection = การตรวจสอบตามรอบ',
  },
  {
    id: 'lis-p6-2',
    grade: 'P6',
    title: 'Book Club Recommendation',
    situation: 'แนะนำหนังสือในชมรมรักการอ่าน',
    audioScript:
      'Student A: Have you finished the biography of Marie Curie? Student B: Yes! I thought it might be too technical at first, but it was actually inspiring and surprisingly easy to follow.',
    question: 'What did Student B think of the book after reading it?',
    choices: [
      'It was boring and confusing.',
      'It was too short to enjoy.',
      'It was inspiring and easy to follow.',
      'It had too many hard math problems.',
    ],
    correctIndex: 2,
    explanationTh:
      'แม้ตอนแรกจะกลัวว่ายากเกินไป (too technical) แต่พออ่านจริงกลับพบว่า "inspiring and surprisingly easy to follow"',
    keyVocab: 'biography = ชีวประวัติ, inspiring = สร้างแรงบันดาลใจ',
  },
  {
    id: 'lis-p6-3',
    grade: 'P6',
    title: 'Preparing for the M.1 Entrance Exam',
    situation: 'คำแนะนำการเตรียมตัวสอบเข้า ม.1',
    audioScript:
      'Instead of staying up late the night before an exam, review your mistake notebook for thirty minutes and get at least eight hours of sleep. A well-rested mind solves tricky problems faster.',
    question: 'What does the speaker advise students to do the night before an exam?',
    choices: [
      'Study all night without sleeping',
      'Review their mistake notebook briefly and sleep at least eight hours',
      'Start learning completely new chapters',
      'Avoid drinking water before bed',
    ],
    correctIndex: 1,
    explanationTh:
      'ผู้พูดแนะนำว่าอย่านอนดึก (Instead of staying up late) ให้ทบทวนสมุดจุดผิด 30 นาทีและนอนอย่างน้อย 8 ชั่วโมง',
    keyVocab: 'instead of = แทนที่จะ, well-rested = พักผ่อนเพียงพอ',
  },
  {
    id: 'lis-p6-4',
    grade: 'P6',
    title: 'Solar Energy Exhibition',
    situation: 'วิทยากรบรรยายในนิทรรศการพลังงานสะอาด',
    audioScript:
      'Welcome to our Green Future exhibit. Unlike fossil fuels, solar panels generate electricity without releasing harmful smoke into the air, making them cleaner for our cities.',
    question: 'What is the main advantage of solar panels mentioned by the speaker?',
    choices: [
      'They only work at night.',
      'They generate electricity without releasing harmful smoke.',
      'They are made entirely of paper.',
      'They replace the need for water.',
    ],
    correctIndex: 1,
    explanationTh:
      'วิทยากรกล่าวว่า "solar panels generate electricity without releasing harmful smoke into the air"',
    keyVocab: 'generate = ผลิต/สร้าง, harmful = เป็นอันตราย',
  },
];

const PRONUNCIATION_BANK: PronunciationItem[] = [
  // ป.4
  {
    id: 'pro-p4-1',
    grade: 'P4',
    focusWord: 'Wednesday',
    phonetic: '/ˈwenz.deɪ/',
    thaiHint: 'เว็นซ-เดย์ (ไม่ออกเสียงตัว d)',
    meaningTh: 'วันพุธ',
    sentence: 'We have science and music on Wednesday.',
  },
  {
    id: 'pro-p4-2',
    grade: 'P4',
    focusWord: 'library',
    phonetic: '/ˈlaɪ.brər.i/',
    thaiHint: 'ไล-เบรอะ-รี',
    meaningTh: 'ห้องสมุด',
    sentence: 'I borrow two storybooks from the school library.',
  },
  {
    id: 'pro-p4-3',
    grade: 'P4',
    focusWord: 'vegetable',
    phonetic: '/ˈvedʒ.tə.bəl/',
    thaiHint: 'เว็จ-เทอะ-เบิล (3 พยางค์)',
    meaningTh: 'ผัก',
    sentence: 'My mother buys fresh vegetables at the market.',
  },
  {
    id: 'pro-p4-4',
    grade: 'P4',
    focusWord: 'chocolate',
    phonetic: '/ˈtʃɒk.lət/',
    thaiHint: 'ช็อก-เลิท (2 พยางค์)',
    meaningTh: 'ช็อกโกแลต',
    sentence: 'She drinks warm chocolate milk in the morning.',
  },
  {
    id: 'pro-p4-5',
    grade: 'P4',
    focusWord: 'island',
    phonetic: '/ˈaɪ.lənd/',
    thaiHint: 'ไอ-เลินด์ (ไม่ออกเสียงตัว s)',
    meaningTh: 'เกาะ',
    sentence: 'Our family visited a peaceful island last summer.',
  },
  // ป.5
  {
    id: 'pro-p5-1',
    grade: 'P5',
    focusWord: 'schedule',
    phonetic: '/ˈskedʒ.uːl/',
    thaiHint: 'สเก็ด-จูล (US) / เช็ด-ยูล (UK)',
    meaningTh: 'ตารางเวลา / ตารางเรียน',
    sentence: 'Please check the bus schedule before leaving school.',
  },
  {
    id: 'pro-p5-2',
    grade: 'P5',
    focusWord: 'temperature',
    phonetic: '/ˈtem.prə.tʃər/',
    thaiHint: 'เท็ม-เพรอะ-เชอร์',
    meaningTh: 'อุณหภูมิ',
    sentence: 'The morning temperature in Chiang Mai is quite cool.',
  },
  {
    id: 'pro-p5-3',
    grade: 'P5',
    focusWord: 'comfortable',
    phonetic: '/ˈkʌmf.tə.bəl/',
    thaiHint: 'คัมฟ์-เทอะ-เบิล',
    meaningTh: 'สะดวกสบาย',
    sentence: 'These running shoes are light and very comfortable.',
  },
  {
    id: 'pro-p5-4',
    grade: 'P5',
    focusWord: 'restaurant',
    phonetic: '/ˈres.trɒnt/',
    thaiHint: 'เรส-เทอรอนท์',
    meaningTh: 'ร้านอาหาร',
    sentence: 'We celebrated grandma’s birthday at a seafood restaurant.',
  },
  {
    id: 'pro-p5-5',
    grade: 'P5',
    focusWord: 'pollinate',
    phonetic: '/ˈpɒl.ɪ.neɪt/',
    thaiHint: 'พอล-ลิ-เนท',
    meaningTh: 'ผสมเกสร',
    sentence: 'Honeybees pollinate flowers while collecting sweet nectar.',
  },
  // ป.6
  {
    id: 'pro-p6-1',
    grade: 'P6',
    focusWord: 'environment',
    phonetic: '/ɪnˈvaɪ.rən.mənt/',
    thaiHint: 'อิน-ไว-เริน-เมินท์',
    meaningTh: 'สิ่งแวดล้อม',
    sentence: 'Recycling plastic helps protect our natural environment.',
  },
  {
    id: 'pro-p6-2',
    grade: 'P6',
    focusWord: 'archaeologist',
    phonetic: '/ˌɑː.kiˈɒl.ə.dʒɪst/',
    thaiHint: 'อาร์-คี-ออล-เลอะ-จิสท์',
    meaningTh: 'นักโบราณคดี',
    sentence: 'The archaeologist discovered ancient pottery near the river.',
  },
  {
    id: 'pro-p6-3',
    grade: 'P6',
    focusWord: 'pronunciation',
    phonetic: '/prəˌnʌn.siˈeɪ.ʃən/',
    thaiHint: 'พระ-นัน-ซี-เอ-เชิน',
    meaningTh: 'การออกเสียง',
    sentence: 'Listening every day improves your English pronunciation.',
  },
  {
    id: 'pro-p6-4',
    grade: 'P6',
    focusWord: 'experiment',
    phonetic: '/ɪkˈsper.ɪ.mənt/',
    thaiHint: 'อิค-สแป-ริ-เมินท์',
    meaningTh: 'การทดลองทางวิทยาศาสตร์',
    sentence: 'Our group recorded the results of the science experiment carefully.',
  },
  {
    id: 'pro-p6-5',
    grade: 'P6',
    focusWord: 'enthusiastic',
    phonetic: '/ɪnˌθjuː.ziˈæs.tɪk/',
    thaiHint: 'อิน-ธิว-ซี-แอส-ทิค',
    meaningTh: 'กระตือรือร้น',
    sentence: 'The students were enthusiastic about the robotics competition.',
  },
];

interface EnglishListeningStudioProps {
  gradeLevel: GradeLevel;
}

export const EnglishListeningStudio: React.FC<EnglishListeningStudioProps> = ({
  gradeLevel,
}) => {
  const [mode, setMode] = useState<'listening' | 'pronunciation'>('listening');
  const [accent, setAccent] = useState<EnglishAccent>(() => loadEnglishSpeechPrefs().accent);
  const [rate, setRate] = useState<SpeechRateOption>(() => loadEnglishSpeechPrefs().rate);
  const [speakingKind, setSpeakingKind] = useState<'none' | 'normal' | 'slow'>('none');
  const [speechError, setSpeechError] = useState<string | null>(null);

  // Listening state
  const [listeningIndex, setListeningIndex] = useState(0);
  const [showTranscript, setShowTranscript] = useState(false);
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [listeningSolvedMap, setListeningSolvedMap] = useState<Record<string, boolean>>({});

  // Pronunciation state
  const [pronIndex, setPronIndex] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [pronResult, setPronResult] = useState<PronunciationCheckResult | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const stopCaptureRef = useRef<(() => void) | null>(null);

  const ttsSupported = useMemo(() => isSpeechSynthesisSupported(), []);
  const micSupported = useMemo(() => isSpeechRecognitionSupported(), []);

  const listeningItems = useMemo(
    () => LISTENING_BANK.filter((item) => item.grade === gradeLevel),
    [gradeLevel]
  );
  const pronItems = useMemo(
    () => PRONUNCIATION_BANK.filter((item) => item.grade === gradeLevel),
    [gradeLevel]
  );

  // Reset indices cleanly when grade level changes
  useEffect(() => {
    stopEnglishSpeech();
    stopCaptureRef.current?.();
    setSpeakingKind('none');
    setIsRecording(false);
    setListeningIndex(0);
    setShowTranscript(false);
    setSelectedChoice(null);
    setPronIndex(0);
    setPronResult(null);
    setMicError(null);
    setSpeechError(null);
  }, [gradeLevel]);

  useEffect(() => {
    return () => {
      stopEnglishSpeech();
      stopCaptureRef.current?.();
    };
  }, []);

  const currentListening = listeningItems[listeningIndex] ?? listeningItems[0];
  const currentPron = pronItems[pronIndex] ?? pronItems[0];

  const solvedCountForGrade = useMemo(
    () => listeningItems.filter((item) => listeningSolvedMap[item.id]).length,
    [listeningItems, listeningSolvedMap]
  );

  const handleChangeAccent = (nextAccent: EnglishAccent) => {
    stopEnglishSpeech();
    setSpeakingKind('none');
    setAccent(nextAccent);
    saveEnglishSpeechPrefs({ accent: nextAccent, rate });
  };

  const handleChangeRate = (nextRate: SpeechRateOption) => {
    stopEnglishSpeech();
    setSpeakingKind('none');
    setRate(nextRate);
    saveEnglishSpeechPrefs({ accent, rate: nextRate });
  };

  const handleSpeak = (text: string, opts?: { slowMode?: boolean }) => {
    const targetKind: 'normal' | 'slow' = opts?.slowMode ? 'slow' : 'normal';
    if (speakingKind === targetKind) {
      stopEnglishSpeech();
      setSpeakingKind('none');
      return;
    }
    setSpeechError(null);
    const slowMode = Boolean(opts?.slowMode);
    const effectiveRate = slowMode ? Math.min(rate, SLOW_PACED_RATE) : rate;
    speakEnglishText(text, {
      accent,
      rate: effectiveRate,
      slowPaced: slowMode || rate <= 0.7,
      pauseBetweenPhrasesMs: slowMode ? 440 : 340,
      onStart: () => setSpeakingKind(targetKind),
      onEnd: () => setSpeakingKind('none'),
      onError: (msg) => {
        setSpeakingKind('none');
        setSpeechError(msg);
      },
    });
  };

  const handleSelectListeningChoice = (choiceIdx: number) => {
    if (!currentListening || selectedChoice !== null) return;
    setSelectedChoice(choiceIdx);
    const isCorrect = choiceIdx === currentListening.correctIndex;
    setListeningSolvedMap((prev) => ({
      ...prev,
      [currentListening.id]: prev[currentListening.id] || isCorrect,
    }));
  };

  const handleNextListening = () => {
    stopEnglishSpeech();
    setSpeakingKind('none');
    setShowTranscript(false);
    setSelectedChoice(null);
    setListeningIndex((prev) => (prev + 1) % listeningItems.length);
  };

  const handleToggleRecord = () => {
    if (isRecording) {
      stopCaptureRef.current?.();
      stopCaptureRef.current = null;
      setIsRecording(false);
      return;
    }
    if (!currentPron) return;
    stopEnglishSpeech();
    setSpeakingKind('none');
    setMicError(null);
    setPronResult(null);

    const stopFn = startEnglishPronunciationCapture({
      accent,
      onResult: (transcript) => {
        const evaluated = evaluatePronunciationMatch(currentPron.sentence, transcript);
        setPronResult(evaluated);
      },
      onError: (msg) => {
        setMicError(msg);
        setIsRecording(false);
      },
      onEnd: () => {
        setIsRecording(false);
        stopCaptureRef.current = null;
      },
    });

    if (stopFn) {
      stopCaptureRef.current = stopFn;
      setIsRecording(true);
    }
  };

  const gradeLabel = gradeLevel === 'P4' ? 'ป.4' : gradeLevel === 'P5' ? 'ป.5' : 'ป.6';

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <Headphones className="h-4 w-4 text-[#0F4C81]" />
            ห้องฝึกฟังและออกเสียงภาษาอังกฤษ (Listening &amp; Pronunciation · {gradeLabel})
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            ฟังเสียงเจ้าของภาษาแบบ US / UK / AU ปรับความเร็ว 0.55x–1.15x พร้อมปุ่มอ่านช้าๆ ชัดๆ ทีละช่วงและฝึกพูดตาม
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Mode segmented tabs */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              onClick={() => {
                stopEnglishSpeech();
                setSpeakingKind('none');
                setMode('listening');
              }}
              className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'listening'
                  ? 'bg-[#0F4C81] text-white'
                  : 'text-slate-600 hover:bg-white'
              }`}
            >
              ฟังแล้วตอบ ({solvedCountForGrade}/{listeningItems.length})
            </button>
            <button
              type="button"
              onClick={() => {
                stopEnglishSpeech();
                setSpeakingKind('none');
                setMode('pronunciation');
              }}
              className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'pronunciation'
                  ? 'bg-[#0F4C81] text-white'
                  : 'text-slate-600 hover:bg-white'
              }`}
            >
              ฝึกออกเสียง ({pronItems.length} คำ)
            </button>
          </div>

          {/* Accent + Speed */}
          <div
            className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5"
            role="group"
            aria-label="เลือกสำเนียงภาษาอังกฤษ"
          >
            {ENGLISH_ACCENT_OPTIONS.map((acc) => (
              <button
                key={acc.value}
                type="button"
                title={acc.descriptionTh}
                onClick={() => handleChangeAccent(acc.value)}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  accent === acc.value ? 'bg-[#0F4C81] text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {acc.labelTh}
              </button>
            ))}
          </div>

          <div
            className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5"
            role="group"
            aria-label="ความเร็วเสียงอ่าน"
          >
            {SPEECH_RATE_OPTIONS.map((spd) => (
              <button
                key={spd.value}
                type="button"
                title={`${spd.label} (${spd.captionTh})`}
                onClick={() => handleChangeRate(spd.value)}
                className={`rounded-md px-2 py-1 font-mono text-[11px] font-semibold transition-colors tabular-nums whitespace-nowrap ${
                  rate === spd.value ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {spd.label}
              </button>
            ))}
            <span className="hidden px-2 text-[11px] font-medium text-slate-500 sm:inline whitespace-nowrap">
              {getSpeechRateCaption(rate)}
            </span>
          </div>
        </div>
      </div>

      {!ttsSupported && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
          เบราว์เซอร์นี้ไม่รองรับเสียงสังเคราะห์ Web Speech API แต่ยังสามารถเปิดสคริปต์และฝึกตอบคำถามได้ตามปกติ
        </div>
      )}

      {speechError && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-700">
          {speechError}
        </div>
      )}

      {/* ==================== LISTENING COMPREHENSION TAB ==================== */}
      {mode === 'listening' && currentListening && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <div className="font-semibold text-slate-900">
              ชุดที่ {listeningIndex + 1}/{listeningItems.length} · {currentListening.title}{' '}
              <span className="font-normal text-slate-500">({currentListening.situation})</span>
            </div>
            <div className="flex items-center gap-2">
              {listeningItems.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    stopEnglishSpeech();
                    setSpeakingKind('none');
                    setListeningIndex(idx);
                    setSelectedChoice(null);
                    setShowTranscript(false);
                  }}
                  className={`h-7 w-7 rounded-md font-mono text-xs font-semibold transition-colors tabular-nums ${
                    idx === listeningIndex
                      ? 'bg-[#0F4C81] text-white'
                      : listeningSolvedMap[item.id]
                        ? 'border border-emerald-300 bg-emerald-50 text-emerald-700'
                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {idx + 1}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={!ttsSupported}
                onClick={() => handleSpeak(currentListening.audioScript)}
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50 ${
                  speakingKind === 'normal'
                    ? 'bg-rose-600 text-white hover:bg-rose-700'
                    : 'bg-[#0F4C81] text-white hover:bg-[#0B3A63]'
                }`}
              >
                {speakingKind === 'normal' ? (
                  <>
                    <Square className="h-3.5 w-3.5 fill-current" />
                    หยุดฟังเสียง
                  </>
                ) : (
                  <>
                    <Volume2 className="h-4 w-4" />
                    ฟังบทสนทนา / ประกาศ ({getEnglishAccentShortLabel(accent)} · {rate}x)
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={!ttsSupported}
                onClick={() => handleSpeak(currentListening.audioScript, { slowMode: true })}
                title="อ่านช้าๆ ชัดๆ ทีละประโยคพร้อมเว้นจังหวะเพื่อให้เด็กฟังตามทัน"
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50 ${
                  speakingKind === 'slow'
                    ? 'border-rose-300 bg-rose-600 text-white hover:bg-rose-700'
                    : 'border-indigo-300 bg-indigo-50 text-indigo-900 hover:bg-indigo-100'
                }`}
              >
                {speakingKind === 'slow' ? (
                  <>
                    <Square className="h-3.5 w-3.5 fill-current" />
                    หยุดอ่านช้า
                  </>
                ) : (
                  <>
                    <Turtle className="h-4 w-4" />
                    อ่านช้าๆ ชัดๆ ({getEnglishAccentShortLabel(accent)} · 0.6x)
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowTranscript((v) => !v)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
              >
                {showTranscript ? (
                  <>
                    <EyeOff className="h-3.5 w-3.5" />
                    ซ่อนสคริปต์
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5" />
                    ดูสคริปต์ (Transcript)
                  </>
                )}
              </button>
            </div>

            {showTranscript ? (
              <div className="rounded-lg border border-slate-200 bg-white p-3.5 text-sm leading-relaxed text-slate-800">
                “{currentListening.audioScript}”
              </div>
            ) : (
              <div className="text-xs text-slate-500">
                แนะนำ: กดฟังเสียงก่อน 1–2 รอบแล้วลองตอบคำถามโดยยังไม่เปิดสคริปต์ เพื่อฝึกทักษะการฟังจริง
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            <div className="text-sm font-semibold text-slate-900">
              Q: {currentListening.question}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {currentListening.choices.map((choice, idx) => {
                const isSelected = selectedChoice === idx;
                const isCorrect = idx === currentListening.correctIndex;
                let cls =
                  'border-slate-200 bg-white text-slate-800 hover:border-[#0F4C81] hover:bg-sky-50/40';
                if (selectedChoice !== null) {
                  if (isCorrect) {
                    cls = 'border-emerald-500 bg-emerald-50 text-emerald-900 font-semibold';
                  } else if (isSelected) {
                    cls = 'border-rose-400 bg-rose-50 text-rose-900';
                  } else {
                    cls = 'border-slate-200 bg-slate-50 text-slate-500';
                  }
                }
                return (
                  <button
                    key={choice}
                    type="button"
                    disabled={selectedChoice !== null}
                    onClick={() => handleSelectListeningChoice(idx)}
                    className={`flex min-h-[42px] items-center justify-between gap-2 rounded-lg border px-3.5 py-2 text-left text-xs transition-colors ${cls}`}
                  >
                    <span>
                      <span className="mr-2 font-mono font-bold">
                        {String.fromCharCode(65 + idx)}.
                      </span>
                      {choice}
                    </span>
                    {selectedChoice !== null && isCorrect && (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    )}
                    {selectedChoice !== null && isSelected && !isCorrect && (
                      <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {selectedChoice !== null && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`text-xs font-bold ${
                    selectedChoice === currentListening.correctIndex
                      ? 'text-emerald-700'
                      : 'text-rose-700'
                  }`}
                >
                  {selectedChoice === currentListening.correctIndex
                    ? 'ถูกต้อง! จับใจความสำคัญได้แม่นยำ'
                    : `คำตอบที่ถูกต้องคือข้อ ${String.fromCharCode(65 + currentListening.correctIndex)}`}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedChoice(null)}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    ตอบใหม่
                  </button>
                  <button
                    type="button"
                    onClick={handleNextListening}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#0F4C81] px-3 py-1 text-xs font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
                  >
                    ข้อถัดไป
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <ExplanationModeBox
                questionKey={`listening-${currentListening.id}`}
                question={`${currentListening.audioScript}\n${currentListening.question}`}
                explanation={currentListening.explanationTh}
                subject="english"
                topic={currentListening.title}
                subtopic={currentListening.situation}
                choices={currentListening.choices}
                correctIndex={currentListening.correctIndex}
                keyVocab={currentListening.keyVocab}
                compact
              />
            </div>
          )}
        </div>
      )}

      {/* ==================== PRONUNCIATION & SHADOWING TAB ==================== */}
      {mode === 'pronunciation' && currentPron && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-slate-700">
              ชุดฝึกออกเสียง {gradeLabel} · คำที่ {pronIndex + 1}/{pronItems.length}
            </div>
            <div className="flex items-center gap-1.5">
              {pronItems.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    stopEnglishSpeech();
                    stopCaptureRef.current?.();
                    setSpeakingKind('none');
                    setIsRecording(false);
                    setPronIndex(idx);
                    setPronResult(null);
                    setMicError(null);
                  }}
                  className={`h-7 w-7 rounded-md font-mono text-xs font-semibold transition-colors tabular-nums ${
                    idx === pronIndex
                      ? 'bg-[#0F4C81] text-white'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {idx + 1}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <div className="font-display text-2xl font-bold tracking-tight text-slate-900">
                  {currentPron.focusWord}
                </div>
                <div className="mt-0.5 font-mono text-xs text-[#0F4C81]">
                  {currentPron.phonetic} · {currentPron.thaiHint}
                </div>
              </div>
              <div className="text-xs font-medium text-slate-600">
                ความหมาย: <span className="font-semibold text-slate-900">{currentPron.meaningTh}</span>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-3 text-sm font-medium text-slate-900">
              “{currentPron.sentence}”
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!ttsSupported}
                onClick={() => handleSpeak(currentPron.focusWord)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap disabled:opacity-50"
              >
                <Volume2 className="h-3.5 w-3.5 text-[#0F4C81]" />
                ฟังคำศัพท์
              </button>

              <button
                type="button"
                disabled={!ttsSupported}
                onClick={() => handleSpeak(currentPron.sentence)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap disabled:opacity-50"
              >
                <Volume2 className="h-3.5 w-3.5" />
                ฟังทั้งประโยค ({getEnglishAccentShortLabel(accent)} · {rate}x)
              </button>

              <button
                type="button"
                disabled={!ttsSupported}
                onClick={() => handleSpeak(currentPron.sentence, { slowMode: true })}
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50 ${
                  speakingKind === 'slow'
                    ? 'border-rose-300 bg-rose-600 text-white hover:bg-rose-700'
                    : 'border-indigo-300 bg-indigo-50 text-indigo-900 hover:bg-indigo-100'
                }`}
              >
                <Turtle className="h-3.5 w-3.5" />
                {speakingKind === 'slow' ? 'หยุดอ่านช้า' : `อ่านช้าๆ ชัดๆ (${getEnglishAccentShortLabel(accent)})`}
              </button>

              {micSupported && (
                <button
                  type="button"
                  onClick={handleToggleRecord}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    isRecording
                      ? 'bg-rose-600 text-white hover:bg-rose-700'
                      : 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  }`}
                >
                  {isRecording ? (
                    <>
                      <MicOff className="h-3.5 w-3.5" />
                      กำลังฟังเสียงพูด... (กดเพื่อหยุด)
                    </>
                  ) : (
                    <>
                      <Mic className="h-3.5 w-3.5" />
                      พูดตามเพื่อตรวจเสียง
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  stopEnglishSpeech();
                  stopCaptureRef.current?.();
                  setSpeakingKind('none');
                  setIsRecording(false);
                  setPronResult(null);
                  setMicError(null);
                  setPronIndex((prev) => (prev + 1) % pronItems.length);
                }}
                className="ml-auto inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
              >
                คำถัดไป
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {!micSupported && (
              <div className="text-[11px] text-slate-500">
                เคล็ดลับ: กด “อ่านช้าๆ ชัดๆ” หรือเลือกความเร็ว 0.55x–0.7x แล้วออกเสียงตาม (Shadowing) 3 รอบ จากนั้นเพิ่มเป็น 1.0x
              </div>
            )}

            {micError && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                {micError}
              </div>
            )}

            {pronResult && (
              <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">ผลการตรวจการออกเสียง</span>
                  <span
                    className={`font-mono text-sm font-bold tabular-nums ${
                      pronResult.similarityPct >= 80
                        ? 'text-emerald-700'
                        : pronResult.similarityPct >= 50
                          ? 'text-amber-700'
                          : 'text-rose-700'
                    }`}
                  >
                    ความแม่นยำ {pronResult.similarityPct}%
                  </span>
                </div>
                <div className="text-xs text-slate-600">
                  เสียงที่ระบบได้ยิน:{' '}
                  <span className="font-medium text-slate-900">
                    “{pronResult.transcript || '(ไม่ได้ยินเสียง)'}”
                  </span>
                </div>
                {pronResult.missedWords.length > 0 && (
                  <div className="text-xs text-amber-700">
                    คำที่ควรฝึกเน้นเพิ่ม: {pronResult.missedWords.join(', ')}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
