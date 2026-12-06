import React, { useEffect, useMemo, useState } from 'react';

import { isChinese, alignSyllables, generateCharacterPinyin } from '../utils/lyrics';
import { repeatsOriginal } from '../lib/multilingual';

const LyricLine = ({ 
  index, 
  originalText, 
  pinyin,
  characterPronunciation,
  translatedText, 
  isActive, 
  fontSettings = { pinyin: 3, zh: 5, en: 3 },
  lyricColors = { pinyin: 'default', hanzi: 'default', english: 'default' },
  onClick,
  label,
  popup = true,
  showPinyin: pinyinVisible = true,
  showEnglish = true,
  pinyinFor,
}) => {

  // 7 steps (0-6): each row scales independently
  const zhSizes =     ['text-base', 'text-lg', 'text-xl', 'text-2xl', 'text-3xl', 'text-4xl', 'text-6xl'];
  const enSizes =     ['text-[10px]', 'text-xs', 'text-sm', 'text-base', 'text-lg', 'text-xl', 'text-2xl'];
  const rtSizes =     ['text-[10px]', 'text-xs', 'text-sm', 'text-base', 'text-lg', 'text-xl', 'text-2xl'];

  const zhClass = zhSizes[fontSettings.zh] || 'text-4xl';
  const enClass = enSizes[fontSettings.en] || 'text-base';
  const rtClass = rtSizes[fontSettings.pinyin] || 'text-base';
  const showPinyin = pinyinVisible && fontSettings.pinyin >= 0;

  const pinyinColor = lyricColors.pinyin !== 'default' ? lyricColors.pinyin : null;
  const hanziColor = lyricColors.hanzi !== 'default' ? lyricColors.hanzi : null;
  const englishColor = lyricColors.english !== 'default' ? lyricColors.english : null;

  const aligned = useMemo(() => characterPronunciation ?? alignSyllables(originalText, pinyin), [originalText, pinyin, characterPronunciation]);
  const [fallback, setFallback] = useState(null);
  useEffect(() => {
    if (aligned || !showPinyin || !originalText || ![...originalText].some(isChinese)) return;
    let cancelled = false;
    generateCharacterPinyin(originalText).then(syllables => {
      if (!cancelled) setFallback({ text: originalText, syllables });
    }).catch(error => console.error('Could not load pinyin:', error));
    return () => { cancelled = true; };
  }, [aligned, originalText, showPinyin]);

  const rubyElements = useMemo(() => {
    if (!originalText) return null;

    const chars = [...originalText];
    // null when the stored pinyin can't be matched 1:1 — we then regenerate per
    // character, which is safe but loses word-context readings (音乐 -> yīn lè).
    const syllables = aligned || (fallback?.text === originalText ? fallback.syllables : null);

    let syllableIndex = 0;

    return chars.map((char, i) => {
      if (isChinese(char)) {
        const py = syllables
          ? syllables[syllableIndex++]
          : '';

        return (
          <ruby key={i}>
            {char}
            {showPinyin && py && (!pinyinFor || pinyinFor(char)) && (
              <>
                {/* rp is the fallback for engines without ruby support: 浪(làng) */}
                <rp>(</rp>
                <rt
                  className={`${rtClass} font-normal tracking-wide ${pinyinColor ? '' : 'text-slate-400'}`}
                  style={{ color: pinyinColor || undefined }}
                >
                  {py}
                </rt>
                <rp>)</rp>
              </>
            )}
          </ruby>
        );
      }
      return <span key={i} className="inline">{char}</span>;
    });
  }, [originalText, aligned, fallback, rtClass, showPinyin, pinyinColor, pinyinFor]);

  // A line originally sung in English is stored in both columns; show it once.
  const showTranslation = showEnglish && Boolean(translatedText) && !repeatsOriginal(originalText, translatedText);
  const zhDefaultClass = isActive ? 'text-primary' : 'text-slate-200';
  
  // Check if line has any Chinese characters
  const hasChinese = Boolean(originalText) && [...originalText].some(isChinese);
  // Latin-only lines use a smaller, more natural size
  const latinOnlyClass = enSizes[Math.min(fontSettings.zh, 4)] || 'text-base';

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={label ?? `Line ${index + 1}: ${originalText}. ${showTranslation ? translatedText : ''} View translations and discussion`}
      aria-haspopup={popup ? 'dialog' : undefined}
      aria-expanded={popup ? isActive : undefined}
      aria-current={!popup && isActive ? 'true' : undefined}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onClick(index); }
      }}
      onClick={event => {
        const selection = window.getSelection();
        if (selection && !selection.isCollapsed && (event.currentTarget.contains(selection.anchorNode) || event.currentTarget.contains(selection.focusNode))) return;
        onClick(index);
      }}
      className={`p-4 rounded-xl transition-all duration-300 cursor-pointer border hover:border-slate-700 ${
        isActive 
          ? 'bg-slate-800/80 border-primary/50 shadow-lg scale-[1.02]' 
          : 'bg-transparent border-transparent hover:bg-slate-900/50'
      }`}
    >
      {/* CHINESE WITH RUBY PINYIN (or Latin-only line) */}
      <div 
        className={`${hasChinese ? zhClass : latinOnlyClass} font-medium mb-2 transition-[font-size,colors] duration-200 leading-relaxed ${
          hanziColor ? '' : (hasChinese ? zhDefaultClass : (isActive ? 'text-primary' : 'text-slate-400 italic'))
        }`}
        style={hanziColor ? { color: hanziColor } : undefined}
      >
        {hasChinese ? rubyElements : originalText}
      </div>

      {/* ENGLISH — only show when there's actually a translation */}
      {showTranslation && (
        <div 
          className={`${enClass} leading-relaxed transition-[font-size] duration-200 ${
            englishColor ? '' : 'text-slate-400'
          }`}
          style={englishColor ? { color: englishColor } : undefined}
        >
          {translatedText}
        </div>
      )}
    </div>
  );
};

export default LyricLine;
