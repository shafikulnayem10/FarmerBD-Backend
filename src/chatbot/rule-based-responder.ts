import { Role } from '../common/enums/role.enum.js';

export interface RuleAnswer {
  ruleId: string;
  reply: string;
}

interface Rule {
  id: string;
  /** Whole message must look like this (short, simple questions only). */
  pattern: RegExp;
  roles?: Role[];
  reply: string;
}

/**
 * Fixed answers to simple, common questions: no LLM call, no data access.
 * Only short messages are matched, so real questions still reach the tools.
 */
const RULES: Rule[] = [
  {
    id: 'GREETING',
    pattern: /^\s*(hi|hello|hey|salam|assalamu ?alaikum|হাই|হ্যালো|আসসালামু ?আলাইকুম|সালাম)[\s!.,।]*$/i,
    reply:
      'আসসালামু আলাইকুম! আমি FarmerBD সহকারী। পণ্য, order, delivery বা আপনার নিজের হিসাব নিয়ে প্রশ্ন করুন। Hello! Ask me about products, orders, deliveries or your own figures.',
  },
  {
    id: 'THANKS',
    pattern: /^\s*(thanks|thank you|ধন্যবাদ)[\s!.,।]*$/i,
    reply: 'আপনাকেও ধন্যবাদ! You are welcome.',
  },
  {
    id: 'HOW_TO_ORDER',
    pattern: /^\s*(?:how (?:do|can) i (?:place an )?(?:order|buy)|how to (?:order|buy))(?: [a-z ]{0,30})?\??\s*$|^\s*(?:কিভাবে|কীভাবে) (?:অর্ডার|order) (?:করব|করবো|করতে হয়)\??\s*$/i,
    reply:
      'Order করতে: পণ্য খুঁজে cart-এ যোগ করুন → cart-এ delivery address বেছে নিন (delivery fee দেখা যাবে) → checkout-এ Cash on Delivery বা অনলাইন payment (Stripe card, test mode) বেছে নিন। একাধিক farmer-এর পণ্য হলে প্রতিটি farmer-এর জন্য আলাদা order হয়। / To order: add products to the cart, pick a delivery address, then check out with Cash on Delivery or online payment.',
  },
  {
    id: 'PAYMENT_OPTIONS',
    pattern: /^\s*(?:what are the payment (?:options|methods)|payment (?:options?|methods?)(?: কী| কি)?|পেমেন্ট (?:অপশন|পদ্ধতি)(?: কী| কি)?)\??\s*$/i,
    reply:
      'দুটি উপায়: Cash on Delivery (পণ্য পৌঁছালে টাকা) আর অনলাইন payment Stripe দিয়ে (card; এখন শুধু test mode)। অনলাইন payment ৩০ মিনিটের মধ্যে শেষ করতে হয়। / Cash on Delivery or online card payment through Stripe (test mode for now); online payment must be finished within 30 minutes.',
  },
  {
    id: 'DELIVERY_FEE',
    pattern: /^\s*(?:how is (?:the )?delivery (?:fee|charge) (?:calculated|decided)|delivery (?:fee|charge) (?:কিভাবে|কীভাবে) (?:হিসাব )?(?:হয়|ঠিক হয়))\??\s*$/i,
    reply:
      'Delivery fee farmer-এর জেলা থেকে আপনার জেলার দূরত্ব আর বর্তমান diesel দামের উপর একটি নির্দিষ্ট সূত্রে হিসাব হয়, সর্বনিম্ন একটি fee আছে। পুরো fee transporter পান; FarmerBD কোনো কমিশন নেয় না। / The fee comes from district distance and the current diesel price, with a minimum; the transporter receives all of it.',
  },
  {
    id: 'PREMIUM_INFO',
    roles: [Role.FARMER],
    pattern: /^\s*(?:what is premium|premium(?: plan| subscription)?(?: কী| কি)|প্রিমিয়াম(?: প্ল্যান)? (?:কী|কি))\??\s*$/i,
    reply:
      'FarmerBD Premium দিলে পাবেন: যেকোনো সময়ের বিক্রির হিসাব, product তুলনা, demand ও দামের trend, seasonality, R1–R6 পরামর্শ আর CSV export। দাম ও মেয়াদ "Subscription" পাতায় দেখুন। Marketplace-এ বিক্রি সবসময় ফ্রি। / Premium unlocks full analytics and CSV export; selling stays free.',
  },
];

export const MAX_RULE_MESSAGE_LENGTH = 80;

export function matchRule(message: string, role: Role): RuleAnswer | null {
  const text = message.trim();
  if (!text || text.length > MAX_RULE_MESSAGE_LENGTH) return null;
  for (const rule of RULES) {
    if (rule.roles && !rule.roles.includes(role)) continue;
    if (rule.pattern.test(text)) return { ruleId: rule.id, reply: rule.reply };
  }
  return null;
}
