import SplitText from '../reactbits/SplitText';

/** Page heading whose words flip up like the pages of an atlas (React Bits SplitText). */
export const Title = ({ text }: { text: string }) =>
  <SplitText key={text} tag="h1" text={text} splitType="words" effect="flip" trigger="load" delay={70} duration={0.8} textAlign="left" className="title" />;
