import { Instrument_Serif } from 'next/font/google';

// The invitation's printed-card typeface, loaded only on invitation pages. Launch Arc itself stays in the
// event face (Major Mono Display) and everything else in Poppins.
export const inviteSerif = Instrument_Serif({ weight: '400', style: ['normal', 'italic'], subsets: ['latin'], variable: '--font-invite', display: 'swap' });
