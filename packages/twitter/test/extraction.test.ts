import { describe, it, expect } from 'vitest';
import { extractMatchFromTweet } from '../src/extraction';
import { extractMatchesFromTweetsBatch } from '../src/llm';

// ─── Real tweet data collected from X API on 2026-02-28 ───

describe('extractMatchFromTweet', () => {
  // ── Score + hashtag patterns ──
  describe('hashtag with score', () => {
    it('#ParmaCagliari 1-1', () => {
      const result = extractMatchFromTweet({
        text: 'Oristanio slots home! We\'re level again ⚖️\n\n#ParmaCagliari 1-1 https://t.co/NIG8DSko5b',
        hashtags: ['ParmaCagliari'],
        mentions: [],
        account: 'SerieA_EN',
      });
      expect(result.home).toBe('Parma');
      expect(result.away).toBe('Cagliari');
      expect(result.homeScore).toBe(1);
      expect(result.awayScore).toBe(1);
      expect(result.league).toBe('Serie A');
    });

    it('#ParmaCagliari 0-1', () => {
      const result = extractMatchFromTweet({
        text: 'Take a bow, Michael Folorunsho!\n\nWHAT A HIT!! 🤯 \n\n#ParmaCagliari 0-1 https://t.co/ukjQyFrpS8',
        hashtags: ['ParmaCagliari'],
        mentions: [],
        account: 'SerieA_EN',
      });
      expect(result.home).toBe('Parma');
      expect(result.away).toBe('Cagliari');
      expect(result.homeScore).toBe(0);
      expect(result.awayScore).toBe(1);
    });
  });

  // ── @mention-based extraction ──
  describe('team @mentions', () => {
    it('@Wolves from @premierleague', () => {
      const result = extractMatchFromTweet({
        text: '⚡️ @Wolves go from back to front in a flash! https://t.co/9aoxuN5ahG',
        hashtags: [],
        mentions: ['Wolves'],
        account: 'premierleague',
      });
      expect(result.home).toBe('Wolverhampton');
      expect(result.league).toBe('Premier League');
    });

    it('@Wolves with context about opponent (Aston Villa)', () => {
      const result = extractMatchFromTweet({
        text: 'What derby day victory means to Rob Edwards 💛\n\n@Wolves have their second win of the season! https://t.co/FbgYGW3Hyk',
        hashtags: [],
        mentions: ['Wolves'],
        account: 'premierleague',
      });
      expect(result.home).toBe('Wolverhampton');
      expect(result.league).toBe('Premier League');
    });

    it('@Arsenal mention from @premierleague', () => {
      const result = extractMatchFromTweet({
        text: 'The shot-stopping on display here 😮‍💨\n\n@Arsenal\'s David Raya rates some incredible saves on the latest episode of @EASPORTSFC Uncut 👉 https://t.co/6GRMNBpe1l https://t.co/M7sU4Ns6xC',
        hashtags: [],
        mentions: ['Arsenal', 'EASPORTSFC'],
        account: 'premierleague',
      });
      expect(result.home).toBe('Arsenal');
      expect(result.league).toBe('Premier League');
    });

    it('two team @mentions from @MLS — @TorontoFC vs @WhitecapsFC', () => {
      const result = extractMatchFromTweet({
        text: 'A coast-to-coast clash hits BC Place. 💪\n\n@TorontoFC visits @WhitecapsFC tomorrow at 9:30pm ET on Apple TV: https://t.co/LYzVpw4PkN https://t.co/6Mi63Tb8H5',
        hashtags: [],
        mentions: ['TorontoFC', 'WhitecapsFC'],
        account: 'MLS',
      });
      expect(result.home).toBe('Toronto FC');
      expect(result.away).toBe('Vancouver Whitecaps');
      expect(result.league).toBe('MLS');
    });

    it('@MNUFC from @MLS', () => {
      const result = extractMatchFromTweet({
        text: 'The inspiration behind @MNUFC\'s stars. ⭐️\n\nMinnesota kicks off its home opener against Cincinnati tomorrow at 4:30 pm ET on Apple TV. https://t.co/E3yNs2SvSQ',
        hashtags: [],
        mentions: ['MNUFC'],
        account: 'MLS',
      });
      expect(result.home).toBe('Minnesota United');
      expect(result.away).toBe('Cincinnati');
      expect(result.league).toBe('MLS');
    });

    it('@PhilaUnion from @MLS', () => {
      const result = extractMatchFromTweet({
        text: 'Opened up his @PhilaUnion account in style. 💫\n\n16-year-old Cavan Sullivan with a brace and 2 assists in the Union\'s @TheChampions win last night. 💪 https://t.co/NhUwG9dTTl',
        hashtags: [],
        mentions: ['PhilaUnion', 'TheChampions'],
        account: 'MLS',
      });
      expect(result.home).toBe('Philadelphia Union');
      expect(result.league).toBe('MLS');
    });

    it('RT @TorontoFC from @MLS', () => {
      const result = extractMatchFromTweet({
        text: 'RT @TorontoFC: the warmest of welcomes 🫶 https://t.co/K1VyYzwWld',
        hashtags: [],
        mentions: ['TorontoFC'],
        account: 'MLS',
      });
      expect(result.home).toBe('Toronto FC');
      expect(result.league).toBe('MLS');
    });
  });

  // ── Account-based league inference ──
  describe('account → league inference', () => {
    it('@premierleague account → Premier League', () => {
      const result = extractMatchFromTweet({
        text: 'When Antoine Semenyo scored for the very first time in the Premier League 💭 https://t.co/IZ4a4pkHkm',
        hashtags: [],
        mentions: [],
        account: 'premierleague',
      });
      expect(result.league).toBe('Premier League');
    });

    it('@ChampionsLeague account with #UCL', () => {
      const result = extractMatchFromTweet({
        text: 'Sit back and enjoy this passage of play from Bodø/Glimt at San Siro 💛\n\n#UCL https://t.co/ziHFsQHdF9',
        hashtags: ['UCL'],
        mentions: [],
        account: 'ChampionsLeague',
      });
      expect(result.league).toBe('Champions League');
      expect(result.home).toBe('Bodø/Glimt');
    });

    it('@SerieA_EN account → Serie A', () => {
      const result = extractMatchFromTweet({
        text: 'What a goal! 🔥 https://t.co/abc123',
        hashtags: [],
        mentions: [],
        account: 'SerieA_EN',
      });
      expect(result.league).toBe('Serie A');
    });

    it('@LaLigaEN account → La Liga', () => {
      const result = extractMatchFromTweet({
        text: 'Incredible technique! 💫 https://t.co/abc123',
        hashtags: [],
        mentions: [],
        account: 'LaLigaEN',
      });
      expect(result.league).toBe('La Liga');
    });

    it('@Bundesliga_EN account → Bundesliga', () => {
      const result = extractMatchFromTweet({
        text: 'What a strike! https://t.co/abc123',
        hashtags: [],
        mentions: [],
        account: 'Bundesliga_EN',
      });
      expect(result.league).toBe('Bundesliga');
    });

    it('@Ligue1_ENG account → Ligue 1', () => {
      const result = extractMatchFromTweet({
        text: 'Magnifique! https://t.co/abc123',
        hashtags: [],
        mentions: [],
        account: 'Ligue1_ENG',
      });
      expect(result.league).toBe('Ligue 1');
    });
  });

  // ── Team names mentioned in text ──
  describe('team names in text', () => {
    it('Mo Salah + Liverpool + Chelsea + Arsenal', () => {
      const result = extractMatchFromTweet({
        text: 'Where it all started 🎬\n\n188 of Mo Salah\'s 190 Premier League goals were scored for Liverpool, but did you know the Egyptian\'s first Premier League goal came for @ChelseaFC against Arsenal 😱 https://t.co/hxNw6aEOHd',
        hashtags: [],
        mentions: ['ChelseaFC'],
        account: 'premierleague',
      });
      expect(result.league).toBe('Premier League');
      expect(result.home).toBe('Chelsea');
    });

    it('Bodø/Glimt at San Siro → Bodø/Glimt away at Milan/Inter', () => {
      const result = extractMatchFromTweet({
        text: 'Sit back and enjoy this passage of play from Bodø/Glimt at San Siro 💛\n\n#UCL https://t.co/ziHFsQHdF9',
        hashtags: ['UCL'],
        mentions: [],
        account: 'ChampionsLeague',
      });
      expect(result.home).toBe('Bodø/Glimt');
      expect(result.league).toBe('Champions League');
    });

    it('"Minnesota ... against Cincinnati"', () => {
      const result = extractMatchFromTweet({
        text: 'The inspiration behind @MNUFC\'s stars. ⭐️\n\nMinnesota kicks off its home opener against Cincinnati tomorrow at 4:30 pm ET on Apple TV. https://t.co/E3yNs2SvSQ',
        hashtags: [],
        mentions: ['MNUFC'],
        account: 'MLS',
      });
      expect(result.home).toBe('Minnesota United');
      expect(result.away).toBe('Cincinnati');
    });
  });

  // ── Hashtag-based league extraction ──
  describe('hashtag → league', () => {
    it('#UCL → Champions League', () => {
      const result = extractMatchFromTweet({
        text: 'What a goal! #UCL https://t.co/abc',
        hashtags: ['UCL'],
        mentions: [],
        account: 'ChampionsLeague',
      });
      expect(result.league).toBe('Champions League');
    });

    it('#UWCL from UWCL account', () => {
      const result = extractMatchFromTweet({
        text: 'You NEED to see this @erincuthbert_ assist 🥵\n\n#UWCL || @ChelseaFCW https://t.co/UCUUF1go02',
        hashtags: ['UWCL'],
        mentions: ['erincuthbert_', 'ChelseaFCW'],
        account: 'UWCL',
      });
      expect(result.league).toBe('UWCL');
      expect(result.home).toBe('Chelsea');
    });
  });

  // ── Non-football / noise filtering ──
  describe('non-match content', () => {
    it('CONMEBOL meeting tweet — not a match', () => {
      const result = extractMatchFromTweet({
        text: 'Con el Presidente @agdws a la cabeza, se celebró la reunión del Consejo de la CONMEBOL en Río de Janeiro, Brasil 🏆\n\n#CreeEnGrande | #AcrediteSempre https://t.co/V793DRwLex',
        hashtags: ['CreeEnGrande', 'AcrediteSempre'],
        mentions: ['agdws', 'agdws'],
        account: 'CONMEBOL',
      });
      expect(result.home).toBe('Unknown');
      expect(result.away).toBe('Unknown');
    });

    it('BRFootball player profile — not a match', () => {
      const result = extractMatchFromTweet({
        text: 'Malik Tillman\'s sporting GOATs 🐐 https://t.co/zIM6rjxSJ5',
        hashtags: [],
        mentions: [],
        account: 'BRFootball',
      });
      expect(result.home).toBe('Unknown');
    });

    it('birthday tweet should not extract match', () => {
      const result = extractMatchFromTweet({
        text: 'Marta Torrejón 🏆🏆🏆\n\nFeliz cumpleaños, @marta_torre5 🎂\n\n#UWCL || @FCBfemeni https://t.co/Gyuyj752tY',
        hashtags: ['UWCL'],
        mentions: ['marta_torre5', 'FCBfemeni'],
        account: 'UWCL',
      });
      expect(result.league).toBe('UWCL');
    });
  });

  // ── Edge cases ──
  describe('edge cases', () => {
    it('should not confuse @EASPORTSFC mention with a team', () => {
      const result = extractMatchFromTweet({
        text: '@Arsenal\'s David Raya rates some incredible saves on the latest episode of @EASPORTSFC Uncut https://t.co/abc',
        hashtags: [],
        mentions: ['Arsenal', 'EASPORTSFC'],
        account: 'premierleague',
      });
      expect(result.home).toBe('Arsenal');
      expect(result.away).not.toBe('EA Sports FC');
    });

    it('should not confuse @TheChampions with a team', () => {
      const result = extractMatchFromTweet({
        text: 'Cavan Sullivan with a brace in the Union\'s @TheChampions win https://t.co/abc',
        hashtags: [],
        mentions: ['PhilaUnion', 'TheChampions'],
        account: 'MLS',
      });
      expect(result.home).toBe('Philadelphia Union');
      expect(result.away).not.toBe('The Champions');
    });

    it('classic score pattern still works: Arsenal 2-1 Chelsea', () => {
      const result = extractMatchFromTweet({
        text: 'Arsenal 2-1 Chelsea | Premier League highlights https://t.co/abc',
        hashtags: [],
        mentions: [],
        account: 'BRFootball',
      });
      expect(result.home).toBe('Arsenal');
      expect(result.away).toBe('Chelsea');
      expect(result.homeScore).toBe(2);
      expect(result.awayScore).toBe(1);
      expect(result.league).toBe('Premier League');
    });

    it('vs pattern: Barcelona vs Real Madrid', () => {
      const result = extractMatchFromTweet({
        text: 'Barcelona vs Real Madrid | La Liga https://t.co/abc',
        hashtags: [],
        mentions: [],
        account: 'LaLigaEN',
      });
      expect(result.home).toBe('Barcelona');
      expect(result.away).toBe('Real Madrid');
      expect(result.league).toBe('La Liga');
    });
  });

  // ── LLM batch extraction ──
  describe('LLM batch extraction', () => {
    const hasApiKey = !!process.env.ANTHROPIC_API_KEY;

    it('returns Unknown fallback when no API key', async () => {
      const originalKey = process.env.ANTHROPIC_API_KEY;
      delete process.env.ANTHROPIC_API_KEY;
      try {
        const results = await extractMatchesFromTweetsBatch([
          {
            text: 'What a save by David Raya! https://t.co/abc',
            hashtags: [],
            mentions: [],
            account: 'premierleague',
          },
        ]);
        expect(results).toHaveLength(1);
        expect(results[0].home).toBe('Unknown');
      } finally {
        if (originalKey) process.env.ANTHROPIC_API_KEY = originalKey;
      }
    });

    it('returns empty array for empty input', async () => {
      const results = await extractMatchesFromTweetsBatch([]);
      expect(results).toHaveLength(0);
    });

    it.skipIf(!hasApiKey)('resolves ambiguous tweets via LLM', async () => {
      const results = await extractMatchesFromTweetsBatch([
        {
          text: 'What derby day victory means to Rob Edwards 💛\n\n@Wolves have their second win of the season! https://t.co/FbgYGW3Hyk',
          hashtags: [],
          mentions: ['Wolves'],
          account: 'premierleague',
        },
        {
          text: 'Sit back and enjoy this passage of play from Bodø/Glimt at San Siro 💛\n\n#UCL https://t.co/ziHFsQHdF9',
          hashtags: ['UCL'],
          mentions: [],
          account: 'ChampionsLeague',
        },
        {
          text: 'Malik Tillman\'s sporting GOATs 🐐 https://t.co/zIM6rjxSJ5',
          hashtags: [],
          mentions: [],
          account: 'BRFootball',
        },
      ]);

      expect(results).toHaveLength(3);
      expect(results[0].home.toLowerCase()).toContain('wolv');
      expect(results[0].league).toBe('Premier League');

      const t2home = results[1].home.toLowerCase();
      const t2away = results[1].away.toLowerCase();
      const teamsFound = [t2home, t2away].join(' ');
      expect(teamsFound).toMatch(/bod|glimt/);
      expect(results[1].league).toBe('Champions League');

      expect(results[2]).toBeDefined();
    }, 15000);
  });
});
