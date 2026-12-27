/**
 * More words that bring one of the app's own props to a POSTER. Place props
 * never reads them: said aloud over a video "how", "now" and "make" would bring
 * something up every other second, but a line that somebody typed and gave no
 * photo has to have a picture, and its loosest word is better than none.
 *
 * Measured on 200 lines nobody had chosen for it (2026-12-26): today's words
 * alone find a prop for 87 of them, with these for 190. No word is in here
 * twice or in PROP_TAGS too, in any form inflectionsOf makes of it.
 */
export const LOOSE_WORDS: Record<string, readonly string[]> = {
  'cash stack': ['wage', 'wallet', 'broke', 'earned', 'rupee'],
  'money bag': ['finance', 'financial', 'wealthier', 'debt', 'loan', 'tax', 'taxes', 'worth'],
  coin: ['paisa'],
  'dollar sign': ['payment', 'invoice', 'bill', 'expense', 'sell', 'selling', 'cheaper', 'cheapest'],
  'chart up': [
    'result', 'improve', 'improvement', 'progress', 'upgrade', 'level', 'higher', 'bigger', 'reach', 'twice', 'triple',
    'more', '2x', '3x', '5x', '10x'
  ],
  'piggy bank': ['saved', 'saver', 'retire', 'retirement', 'emi'],
  gem: ['quality', 'exclusive', 'unique', 'crystal', 'polished', 'finest', 'limited'],
  lightbulb: ['bulb', 'clever', 'imagine', 'imagination', 'innovate', 'innovation', 'invent', 'invention', 'concept', 'advice'],
  brain: [
    'learned', 'learnt', 'remember', 'forget', 'forgot', 'know', 'knew', 'understand', 'wisdom', 'habit', 'decide', 'decision'
  ],
  target: ['purpose', 'mission', 'specific', 'exact', 'precision', 'consistent', 'consistency', 'discipline'],
  magnet: ['grip', 'stick', 'addictive', 'pull'],
  key: ['solve', 'solved', 'opportunity', 'opportunities', 'door', 'entrance'],
  lock: ['safety', 'warranty', 'trustworthy'],
  'magnifying glass': ['find', 'found', 'seek', 'explore', 'compare', 'hidden'],
  gear: ['process', 'system', 'install', 'installed', 'engineer', 'engineering', 'mechanic', 'technical', 'update'],
  fire: ['smoke', 'grill', 'grilled', 'bbq', 'barbecue', 'heated', 'passion', 'motivation', 'motivated', 'hustle', 'chilli'],
  rocket: ['start', 'started', 'begin', 'go', 'ready', 'soon', 'future', 'space', 'momentum', 'soar'],
  hundred: ['everything', 'total', 'totally', 'full', 'fully', 'completely', 'definitely', 'true', 'sure'],
  lightning: ['sudden', 'suddenly', 'intense', 'electricity', 'volt'],
  bomb: ['explosive', 'ruin', 'ruined', 'attack', 'epic'],
  trophy: ['won', 'beats', 'proud', 'pride', 'greatest', 'top', 'champions'],
  crown: ['leader', 'leadership', 'empire', 'kingdom', 'prince', 'princess', 'luxurious'],
  star: [
    'review', 'popular', 'special', 'talent', 'wish', 'dream', 'believe', 'superb', 'brilliant', 'wonderful', 'fantastic',
    'stunning'
  ],
  medal: ['experience', 'experienced', 'professional', 'skilled', 'brave', 'honour', 'honor', 'olympic', 'olympics'],
  heart: [
    'thank', 'thanks', 'grateful', 'gratitude', 'feel', 'emotion', 'emotional', 'kiss', 'couple', 'valentine', 'cry', 'cried',
    'crying', 'tears', 'loved', 'girlfriend', 'boyfriend', 'yours', 'kindness', 'life', 'health', 'sorry', 'blessed',
    'blessing'
  ],
  'thumbs up': ['good', 'great', 'better', 'nice', 'easy', 'easier', 'easiest', 'simple', 'positive', 'satisfied', 'okay'],
  check: ['yes', 'rule', 'list', 'done', 'finished', 'completed', 'included', 'sorted', 'right', 'todo'],
  cross: [
    'no', "don't", 'dont', "can't", 'cant', "won't", 'wont', 'nothing', 'nobody', 'none', 'zero', 'without', 'impossible',
    'skip', 'gone', 'end', 'refuse'
  ],
  warning: ['trouble', 'difficult', 'worry', 'worried', 'scared', 'fear', 'afraid'],
  question: ['how', 'ask', 'asked', 'guess', 'maybe', 'unknown'],
  exclamation: ['big', 'biggest', 'massive', 'now', 'only', 'shocked', 'unreal', 'wild', 'must'],
  eyes: ['look', 'see', 'saw', 'seen', 'view', 'show', 'shown', 'sight', 'vision', 'visual', 'invisible', 'preview', 'blind'],
  phone: ['app', 'apps', 'call', 'screen', 'pocket', 'whatsapp', 'android', 'iphone', 'dial'],
  camera: [
    'photograph', 'shot', 'capture', 'captured', 'shutter', 'pose', 'photoshoot', 'filter', 'blur', 'blurry', 'filmed',
    'recorded', 'tripod', 'drone'
  ],
  microphone: ['radio', 'speech'],
  megaphone: ['introducing', 'noisy', 'noise', 'louder', 'public', 'new', 'newest', 'ads'],
  bell: ['join'],
  play: ['youtube', 'tiktok', 'shorts', 'live'],
  clock: ['time', 'minute', 'hour', 'late', 'early', "o'clock", 'oclock', 'noon', 'waited', 'delay', 'slow', 'quickly'],
  calendar: [
    'today', 'yesterday', 'day', 'week', 'month', 'year', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday',
    'sunday', 'january', 'february', 'march', 'april', 'june', 'july', 'august', 'september', 'october', 'november',
    'december', 'booking', 'booked', 'season'
  ],
  gift: ['present', 'ribbon', 'wrapped', 'wrap', 'santa', 'xmas'],
  rings: ['altar', 'ceremony', 'commitment', 'promise', 'fiance', 'bachelorette', 'eternal'],
  cake: ['chocolate', 'cupcake', 'candy', 'cookie', 'brownie', 'pastry', 'treat'],
  champagne: ['beer', 'whisky', 'vodka', 'bar', 'pub', 'nightlife'],
  bouquet: ['beautiful', 'spring', 'wildflower', 'lily', 'tulip', 'orchid', 'sunflower', 'daisy', 'lavender'],
  balloons: ['fun', 'smile', 'laugh', 'laughing', 'enjoy', 'excited', 'exciting', 'happiness', 'funny'],
  'party popper': ['hurray', 'woohoo', 'clap', 'applause', 'celebrated', 'grand'],
  badge: ['real', 'brand', 'name', 'approved', 'guaranteed', 'licensed', 'member', 'membership', 'identity', 'since'],
  'chart down': ['less', 'fewer', 'lower', 'low', 'fell', 'falling', 'lose', 'losing', 'lost', 'reduce', 'shrink'],
  'shopping cart': ['order', 'ordered', 'bought', 'sold', 'seller', 'product', 'stock'],
  'thumbs down': ['bad', 'worse', 'ugly', 'annoying', 'disappointing', 'poor', 'useless', 'waste', 'lame', 'ordinary'],
  skull: ['ghost', 'horror', 'halloween', 'poison'],
  arrow: ['next', 'forward', 'ahead', 'path', 'way', 'step', 'turn', 'up'],
  siren: ['drill', 'accident', 'crime', 'hospital'],
  robot: ['robotic', 'automated', 'artificial'],
  'ai chip': ['tech', 'technology', 'digital', 'electronics', 'electronic'],
  sparkles: ['clean', 'cleaning', 'transform', 'transformation', 'glitter', 'dazzle', 'makeover', 'change', 'changed'],
  'neural net': ['complex', 'connected', 'model', 'pattern'],
  'chat bubble': ['talk', 'talking', 'message', 'text', 'word', 'gossip', 'feedback', 'discuss', 'discussion', 'language', 'sms'],
  laptop: ['work', 'working', 'worked', 'job', 'office', 'desk', 'project', 'keyboard', 'career', 'employee'],
  code: ['program', 'hacker'],
  browser: ['page', 'google', 'blog'],
  cloud: ['downloaded', 'uploaded', 'sky', 'folder'],
  wifi: ['broadband', '5g'],
  battery: ['stress', 'stressed', 'rest', 'drain', 'lasting', 'overworked'],
  cursor: ['press', 'touch', 'choose', 'pick', 'select', 'submit', 'register', 'signup'],
  globe: ['everywhere', 'universe', 'ocean', 'sea', 'nation', 'national', 'continent', 'india', 'indian', 'america'],
  link: ['share', 'sharing', 'shared', 'attach', 'referral'],
  email: ['letter', 'invite', 'invitation', 'send', 'sent', 'rsvp', 'envelope'],
  hashtag: ['post', 'posting', 'posted', 'instagram', 'social', 'category'],
  'at sign': ['handle'],
  toggle: ['option', 'mode'],
  'game controller': ['playstation', 'xbox', 'nintendo', 'quest'],
  headphones: ['sound', 'hear', 'heard', 'ears', 'quiet', 'silence', 'silent'],
  'vr headset': ['reality', 'hologram', 'futuristic'],
  database: ['file', 'information', 'archive', 'excel', 'document'],
  bug: ['insect', 'virus', 'malware'],
  'coffee cup': ['cup', 'mug', 'brew', 'bean', 'roast'],
  'tea glass': ['steam', 'ginger', 'biscuit'],
  bread: ['baked', 'oven', 'butter', 'crust', 'wheat'],
  pizza: ['cheese', 'cheesy', 'italian'],
  burger: ['bite', 'juicy', 'crispy', 'crunchy', 'chicken'],
  'rice bowl': ['bowl', 'noodle', 'ramen', 'spice', 'masala'],
  'dinner plate': [
    'taste', 'dish', 'flavour', 'flavor', 'serve', 'served', 'snack', 'fork', 'spoon', 'tables', 'diet', 'yum', 'egg', 'meat',
    'salad'
  ],
  'ice cream': ['ice', 'cone', 'melt', 'scoop', 'vanilla'],
  'water bottle': ['drink', 'refill', 'plastic', 'swim', 'pool', 'wash', 'river', 'juice'],
  'cooking pot': ['homemade', 'cooker', 'stir', 'boil', 'pot', 'pan'],
  ticket: ['seat', 'entry', 'pass', 'gate', 'stage', 'audience', 'admission', 'vip'],
  'music note': ['dance', 'dancer', 'band', 'vibe', 'drum'],
  dress: ['wear', 'wearing', 'wore', 'worn', 'style', 'stylish', 'silk', 'fabric', 'elegant', 'stitch', 'stitching'],
  tshirt: ['cotton', 'size', 'fit', 'laundry', 'oversized', 'jersey'],
  sneaker: ['run', 'ran', 'runner', 'running', 'walk', 'foot', 'feet', 'kilometre', 'kilometer', 'km', 'mile', 'boot', 'sole'],
  handbag: ['bag', 'carry', 'accessory', 'accessories'],
  lipstick: ['beauty', 'skin', 'lip', 'nails', 'manicure', 'glam', 'glamour', 'gorgeous', 'oily'],
  perfume: ['smell', 'spray', 'odour', 'essence'],
  necklace: ['silver', 'pearl', 'karat'],
  sunglasses: ['cool', 'beach', 'shades', 'swag'],
  'film roll': ['old', 'older', 'classic', 'history', 'negative', 'grain', '90s', '80s', '1990s'],
  scissors: ['cut', 'edit', 'editor', 'edited', 'hair', 'hairstyle', 'half', 'shorter', 'split'],
  pencil: [
    'draw', 'drawing', 'drew', 'design', 'designer', 'note', 'notebook', 'wrote', 'written', 'poem', 'poet', 'art', 'artist',
    'paint', 'painting', 'colour', 'color', 'font', 'logo', 'script', 'create', 'signature'
  ],
  house: ['home', 'inside', 'window', 'indoors', 'roof', 'neighbour', 'neighbor', 'estate'],
  bed: ['wake', 'awake', 'lazy', 'sleepy'],
  sofa: ['relax', 'comfort', 'comfortable', 'comfy', 'cosy', 'cozy', 'chill', 'calm', 'interior'],
  lamp: ['bright', 'brighter', 'dim'],
  storefront: ['open', 'opened', 'opening', 'store', 'visit', 'business', 'businesses', 'owner', 'local'],
  'shopping bag': ['drop', 'haul', 'collection', 'arrival', 'piece'],
  package: ['box', 'deliver', 'delivered', 'ship', 'shipped', 'arrive', 'arrived', 'pack'],
  'price tag': ['off', 'label', 'bargain', 'lowest'],
  hammer: [
    'handmade', 'handcrafted', 'craft', 'crafted', 'craftsman', 'craftsmanship', 'build', 'built', 'builder', 'make', 'made',
    'fix', 'fixed', 'tool'
  ],
  book: [
    'story', 'stories', 'study', 'school', 'student', 'teacher', 'teach', 'taught', 'lesson', 'class', 'course', 'exam',
    'guide', 'novel', 'education'
  ],
  'baby bottle': ['milk', 'born', 'birth'],
  clapperboard: ['action', 'scene', 'director', 'actor', 'actress', 'drama', 'oscar', 'premiere'],
  sun: ['morning', 'dawn', 'daylight', 'warm'],
  moon: ['night', 'tonight', 'evening', 'dark', 'darkness'],
  'rain cloud': ['sad', 'storm', 'wet', 'gloomy', 'flood'],
  umbrella: ['shelter', 'cover', 'covered'],
  snowflake: ['cold', 'freeze', 'frozen', 'icy', 'fridge'],
  plant: ['fresh', 'natural', 'organic', 'green', 'eco', 'seed', 'leaf', 'healthy', 'vegan', 'vegetable'],
  tree: ['nature', 'root', 'sustainable', 'environment', 'autumn', 'mountain', 'outdoor', 'outside'],
  dog: ['loyal', 'loyalty', 'bark'],
  cat: ['whisker', 'curiosity'],
  'teddy bear': ['soft', 'hugs', 'hugging', 'gentle', 'adorable'],
  garland: ['tradition', 'traditional', 'culture', 'decorate', 'decoration', 'auspicious'],
  'ring light': ['light', 'studio', 'creator', 'spotlight'],
  airplane: ['fly', 'flew', 'landed', 'freedom'],
  car: ['drive', 'driver', 'ride', 'road', 'traffic', 'fuel', 'petrol', 'wheel', 'tyre', 'race'],
  suitcase: ['adventure', 'journey', 'escape', 'leave', 'resort'],
  'map pin': [
    'map', 'place', 'address', 'street', 'where', 'near', 'jaipur', 'goa', 'mumbai', 'delhi', 'hyderabad', 'bangalore',
    'bengaluru', 'chennai', 'kolkata', 'pune', 'london', 'paris', 'dubai', 'landmark'
  ],
  dumbbell: [
    'strong', 'stronger', 'strength', 'weight', 'train', 'training', 'trainer', 'sweat', 'body', 'lift', 'heavy', 'hard',
    'harder', 'hardest', 'challenge', 'exercise', 'athlete', 'yoga'
  ],
  football: ['match', 'kick', 'score', 'tournament', 'ball', 'league', 'kickoff'],
  'cricket bat': ['bat', 'batting', 'century'],
  stopwatch: ['second', 'fastest', 'faster', 'sprint', 'lap', 'pace'],
  family: [
    'together', 'people', 'everyone', 'everybody', 'friend', 'child', 'son', 'brother', 'sister', 'grandpa', 'grandfather',
    'grandmother', 'uncle', 'aunt', 'cousin', 'generation', 'human'
  ],
  'waving hand': ['hey', 'hand', 'wave', 'guys'],
  handshake: ['help', 'support', 'team', 'hire', 'lawyer', 'meet', 'met', 'community'],
  diya: ['hope', 'peace'],
  'photo prints': ['moment', 'image', 'frame', 'thumbnail', 'gallery']
}

/**
 * Telugu and Hindi, for the wedding, the food and the shop: without these such
 * a line found no picture at all. Each is the beginning of a word, for its
 * endings are written onto it (పెళ్లికి, दुकानों); one of three signs or fewer
 * is the whole word.
 */
export const INDIC_WORDS: Record<string, readonly string[]> = {
  rings: ['పెళ్లి', 'పెళ్ళి', 'వివాహ', 'నిశ్చితార్థ', 'शादी', 'शादियाँ', 'शादियों', 'विवाह', 'सगाई', 'ब्याह'],
  bouquet: ['పెళ్లికూతురు', 'పెళ్ళికూతురు', 'వధువు', 'పువ్వు', 'పూలు', 'दुल्हन', 'वधू', 'फूल'],
  garland: ['పూలమాల', 'దండ', 'वरमाला', 'जयमाला'],
  diya: ['దీపావళి', 'దీపం', 'పూజ', 'दीवाली', 'दिवाली', 'दीपावली', 'दीया', 'पूजा'],
  dress: ['చీర', 'దుస్తులు', 'లెహంగా', 'साड़ी', 'साड़ियाँ', 'लहंगा', 'लहंगे', 'कपड़े', 'कपड़ों'],
  necklace: ['నగలు', 'నగల', 'బంగార', 'गहने', 'गहनों', 'ज़ेवर'],
  lipstick: ['మేకప్', 'मेकअप'],
  camera: ['ఫోటో', 'ఫొటో', 'కెమెరా', 'फोटो', 'तस्वीर', 'कैमरा', 'कैमरे'],
  play: ['వీడియో', 'वीडियो'],
  'photo prints': ['ఆల్బమ్', 'జ్ఞాపక', 'एल्बम', 'याद', 'यादें', 'यादों'],
  family: ['కుటుంబ', 'పిల్లల', 'పిల్లలు', 'అమ్మ', 'నాన్న', 'స్నేహితు', 'परिवार', 'बच्चे', 'बच्चों', 'माँ', 'पापा', 'दोस्त'],
  heart: ['ప్రేమ', 'హృదయ', 'ధన్యవాద', 'प्यार', 'प्रेम', 'दिल', 'धन्यवाद', 'शुक्रिया'],
  cake: ['కేక్', 'పుట్టినరోజు', 'केक', 'जन्मदिन', 'मिठाई'],
  'rice bowl': ['బిర్యానీ', 'అన్నం', 'बिरयानी', 'चावल'],
  'dinner plate': ['భోజన', 'విందు', 'రుచి', 'వంటకా', 'खाना', 'खाने', 'भोजन', 'स्वाद', 'दावत'],
  'tea glass': ['టీ', 'చాయ్', 'चाय'],
  'coffee cup': ['కాఫీ', 'कॉफी'],
  bread: ['రొట్టె', 'బ్రెడ్', 'रोटी', 'ब्रेड'],
  pizza: ['పిజ్జా', 'पिज्जा'],
  burger: ['బర్గర్', 'बर्गर'],
  'ice cream': ['ఐస్క్రీ', 'आइसक्रीम'],
  'water bottle': ['నీళ్లు', 'నీళ్ళు', 'पानी'],
  storefront: ['దుకాణ', 'షాపు', 'दुकान'],
  'shopping bag': ['షాపింగ్', 'शॉपिंग', 'खरीदारी'],
  'price tag': ['ధర', 'ధరలు', 'ధరలో', 'తగ్గింపు', 'డిస్కౌంట్', 'कीमत', 'दाम', 'दामों', 'छूट', 'डिस्काउंट'],
  gift: ['బహుమతి', 'ఉచిత', 'उपहार', 'तोहफा', 'तोहफे', 'मुफ्त'],
  'money bag': ['డబ్బు', 'पैसा', 'पैसे', 'पैसों'],
  calendar: ['తేదీ', 'రోజు', 'రోజులు', 'రోజుల్లో', 'వారం', 'నెల', 'तारीख', 'दिन', 'दिनों', 'हफ्ता', 'हफ्ते', 'महीना', 'महीने'],
  clock: ['సమయ', 'గంటలు', 'గంటల్లో', 'నిమిషా', 'समय', 'घंटे', 'घंटों', 'मिनट'],
  house: ['ఇల్లు', 'ఇంటి', 'ఇంట్లో', 'घर', 'घरों'],
  phone: ['ఫోన్', 'फोन'],
  book: ['పుస్తక', 'కథలు', 'किताब', 'कहानी', 'कहानियाँ'],
  'music note': ['సంగీత', 'పాటలు', 'संगीत', 'गाना', 'गाने', 'गानों'],
  'map pin': ['హైదరాబాద్', 'విజయవాడ', 'చిరునామా', 'हैदराबाद', 'दिल्ली', 'मुंबई', 'जयपुर'],
  'waving hand': ['నమస్తే', 'నమస్కార', 'नमस्ते', 'नमस्कार'],
  sun: ['ఉదయ', 'सुबह'],
  moon: ['రాత్రి', 'रात', 'रातें'],
  'rain cloud': ['వర్షం', 'వర్షంలో', 'వాన', 'बारिश']
}
