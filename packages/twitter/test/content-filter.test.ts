import { describe, it, expect } from 'vitest';
import { isHighlightTweet } from '../src/content-filter';

describe('content filter', () => {
  describe('rejects non-highlight content', () => {
    const noise = [
      ['promo with snapdragon', 'Surfing Sundays ft. Matheus 🏄‍♂️ 🤳 @Snapdragon x #ShotOnSnapdragon https://t.co/5Rk'],
      ['promo selfie emoji', 'Air Šeško in front of the Stretford End! 😍 🤳 @Snapdragon x #ShotOnSnapdragon https://t.co/abc'],
      ['nostalgia clip', 'Daniele De Rossi = PASSION ❤️‍🔥 https://t.co/ZD4'],
      ['player praise', 'Lamine Camara. What a player. 🇸🇳🌠 https://t.co/W4H'],
      ['callup news', 'Endrick is back with Brazil! 😍🇧🇷 https://t.co/JJS'],
      ['callup news 2', '✅️ First Brazil call-up ✅️ 19th @premierleague goal of the season A good day for Igor Thiago 🇧🇷 https://t.co/re'],
      ['compilation count', 'We count six or seven Casemiro celebrations here 😏 https://t.co/yLg'],
      ['fan poll', 'Liverpool fans predict which PL club will miss out on the UCL next season 😬 (w/ @milesxaddy) https://t.co/2JJ'],
      ['RT lineup', 'RT @ACFFiorentinaEN: XI💜⚜️ Powered by @BetwayScores  #forzaviola #fiorentina #seriea https://t.co/gsr'],
      ['nostalgia', 'Never forget Oleg Salenko—the 1994 World Cup Golden Boot winner who scored six goals https://t.co/7JM'],
    ];

    for (const [label, text] of noise) {
      it(`rejects: ${label}`, () => {
        expect(isHighlightTweet(text, true, 'SomeAccount')).toBe(false);
      });
    }
  });

  describe('accepts legitimate highlights', () => {
    const highlights = [
      ['goal with match hashtag and score', 'An amazing solo run from Dodô gives Fiorentina their THIRD of the night! 👏 #CremoneseFiorentina 0-3 https://t.co/q3G'],
      ['goal with match hashtag', 'Piccoli pulls out a wonderful finish to double the visitors\' advantage! 🤯 #CremoneseFiorentina 0-2 https://t.co/j7I'],
      ['match hashtag only', 'Dallinga\'s decisive strike in Reggio Emilia 🎯 #SassuoloBologna https://t.co/uWs'],
      ['match hashtag with goals', 'Two goals in two minutes for Antonio Caracciolo ✌ #PisaCagliari https://t.co/6ya'],
      ['winning goal with match hashtag', 'The winning goal at the Olimpico 🦅 #LazioMilan https://t.co/BgF'],
      ['goal with match hashtag + campaign', 'Douvikas hits double digits this #SerieA campaign 🔟 #ComoRoma https://t.co/JBY'],
      ['score line', 'Arsenal 3-1 Everton | Premier League Highlights https://t.co/abc'],
      ['vs pattern', 'Chelsea vs Newcastle | Full highlights https://t.co/abc'],
      ['opens scoring with hashtag', 'Parisi slides it past the keeper to open the scoring! 🔥 #CremoneseFiorentina 0-1 https://t.co/SM'],
    ];

    for (const [label, text] of highlights) {
      it(`accepts: ${label}`, () => {
        expect(isHighlightTweet(text, true, 'SomeAccount')).toBe(true);
      });
    }
  });
});
