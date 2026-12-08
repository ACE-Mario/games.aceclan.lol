// Questions for ACE Summit, in five difficulty tiers. The game server reads this file
// (restart the games server after editing).
//
//   t1  rungs 1-3      (100 - 300)          everyone should know these
//   t2  rungs 4-6      (500 - 2,000)        easy general knowledge
//   t3  rungs 7-9      (4,000 - 16,000)     a proper quiz question
//   t4  rungs 10-12    (32,000 - 125,000)   hard
//   t5  rungs 13-15    (250,000 - 1,000,000) very hard, but still guessable
//
// One question per line:   Question? | Right answer | Wrong answer | Wrong answer | Wrong answer
// The right answer always goes first; the game shuffles the order. Every question needs exactly
// three wrong answers. Lines starting with # are ignored. Don't use the | or ` characters.
window.SUMMIT_PACKS = {
  t1: { name: "Tier 1 (rungs 1-3)", questions: `
    Which of these animals says "moo"? | Cow | Sheep | Duck | Horse
    What colour do you get by mixing blue and yellow? | Green | Purple | Orange | Brown
    How many legs does a spider have? | Eight | Six | Ten | Four
    Which of these is a fruit? | Banana | Carrot | Potato | Onion
    What is frozen water called? | Ice | Steam | Fog | Dew
    How many days are in a week? | Seven | Five | Six | Eight
    Which planet do we live on? | Earth | Mars | Venus | Jupiter
    What do bees make? | Honey | Milk | Silk | Wax crayons
    Which of these is used to tell the time? | Clock | Kettle | Ladder | Stapler
    What shape has three sides? | Triangle | Square | Circle | Pentagon
    Which season comes after winter? | Spring | Summer | Autumn | Monsoon
    In which room would you usually find a bath? | Bathroom | Kitchen | Garage | Attic
    What is the opposite of "hot"? | Cold | Warm | Wet | Loud
    Which of these is a breakfast cereal grain? | Oats | Pebbles | Sawdust | Sand
    How many wheels does a bicycle have? | Two | Three | Four | One
    What do you call a baby cat? | Kitten | Puppy | Cub | Foal
    What do you call a baby dog? | Puppy | Kitten | Calf | Lamb
    Which of these lives in water and has gills? | Fish | Eagle | Squirrel | Snake
    What colour is a ripe strawberry? | Red | Blue | Green | Purple
    Which of these do you wear on your feet? | Shoes | Gloves | Hats | Scarves
    What falls from clouds when it rains? | Water | Sand | Leaves | Feathers
    How many hours are in a day? | 24 | 12 | 48 | 60
    Which of these is a musical instrument? | Guitar | Spatula | Hammer | Teapot
    Which animal is known as the king of the jungle? | Lion | Elephant | Giraffe | Zebra
    What is the colour of the sky on a clear day? | Blue | Green | Orange | Pink
    Which of these is a vegetable? | Broccoli | Apple | Cherry | Mango
    What do you use to cut paper? | Scissors | Spoon | Pillow | Brush
    What is 2 + 2? | 4 | 3 | 5 | 22
    Which of these is the biggest? | Elephant | Mouse | Cat | Rabbit
    What does a thermometer measure? | Temperature | Weight | Height | Speed
    Which of these comes from a chicken? | Eggs | Wool | Silk | Honey
    What is the name for a group of stars that form a picture in the sky? | Constellation | Comet | Crater | Canyon
    Which of these is a sport played with a round ball and goals? | Football | Chess | Darts | Archery
    How many months are in a year? | Twelve | Ten | Eleven | Fourteen
    In the nursery rhyme, who jumped over the moon? | The cow | The dish | The cat | The spoon
    What do you call the person who flies a plane? | Pilot | Captain Hook | Chef | Plumber
    Which of these is a primary colour of paint? | Red | Green | Purple | Orange
    What is the main ingredient of chips and crisps? | Potato | Rice | Corn | Wheat
    What colour are emeralds? | Green | Red | Blue | Yellow
    Which of these animals can fly? | Bat | Penguin | Ostrich | Kangaroo
    Which body part do you use to smell? | Nose | Ear | Elbow | Knee
    What is the plural of "mouse"? | Mice | Mouses | Meese | Mousen
    Which of these is a hot drink usually made from beans? | Coffee | Lemonade | Milkshake | Orange juice
    What is the first letter of the English alphabet? | A | Z | B | E
    How many sides does a square have? | Four | Three | Five | Six
    Which of these do you need to make a phone call? | Phone | Fork | Pillow | Candle
    What is the opposite of "up"? | Down | Left | Over | In
    What do caterpillars turn into? | Butterflies or moths | Beetles | Spiders | Snails
    Which of these is a famous mouse created by Walt Disney? | Mickey | Jerry | Stuart | Speedy
    What do you call a house made of ice blocks? | Igloo | Tepee | Hut | Bungalow
    Which of these is something you'd find at the beach? | Sand | Snow drifts | Cacti | Glaciers
    What does a red traffic light mean? | Stop | Go | Speed up | Turn left
    Which of these animals has a trunk? | Elephant | Rhino | Hippo | Camel
    Which meal is eaten in the morning? | Breakfast | Dinner | Supper | Tea
    What is the colour of a banana when it's ripe? | Yellow | Blue | Black | Red
    In which game do you shout "checkmate"? | Chess | Monopoly | Snap | Draughts
    What do you call the frozen white stuff that falls in winter? | Snow | Hail | Sleet | Frost
    Which of these is a pet that purrs? | Cat | Goldfish | Hamster | Parrot
    How many minutes are in an hour? | 60 | 100 | 30 | 24
    Which of these is a famous plumber in a red cap from Nintendo games? | Mario | Sonic | Link | Kirby
    What does a carpenter mainly work with? | Wood | Glass | Cloth | Ice
    Which of these is not a colour of the rainbow? | Pink | Red | Green | Violet
    What do you call the hard covering on a tortoise's back? | Shell | Scales | Feathers | Fur
    Which of these is a sweet treat made from cocoa? | Chocolate | Popcorn | Pretzel | Cracker
    What is 10 minus 3? | 7 | 6 | 8 | 13
    Which tool do you use to bang in a nail? | Hammer | Saw | Screwdriver | Ruler
    Which part of a plant is usually underground? | Roots | Petals | Leaves | Flowers
    What do you call the person who delivers letters? | Postman or postwoman | Milkman | Lumberjack | Lifeguard
    Which of these is a famous blue hedgehog from Sega games? | Sonic | Spike | Spyro | Crash
    What is the opposite of "full"? | Empty | Heavy | Round | Tall
    In football, how many points is a win usually worth in a league table? | Three | One | Two | Five
    Which of these makes a "hiss" sound? | Snake | Dog | Cow | Owl
    What colour is a London double-decker bus traditionally? | Red | Green | Yellow | Blue
    Which of these is a big, hot, sandy place with very little rain? | Desert | Rainforest | Swamp | Tundra
    What do you call a doctor for animals? | Vet | Dentist | Surgeon | Optician
    Which of these birds is famous for being able to talk? | Parrot | Pigeon | Crow | Robin
    What is the name of the toy bear named after US President Roosevelt? | Teddy bear | Paddington | Rupert | Pooh
    Which fruit is used to make guacamole? | Avocado | Apple | Pear | Plum
    In the game of Minecraft, what green creature explodes? | Creeper | Zombie | Enderman | Skeleton
    What do you call the meal eaten in the middle of the day? | Lunch | Breakfast | Supper | Brunch
    Which of these is a place where you borrow books? | Library | Bakery | Garage | Stadium
    What does a compass needle point towards? | North | South | East | Up
    Which number comes after 99? | 100 | 98 | 1000 | 909
    Which of these do you blow out on a birthday cake? | Candles | Balloons | Sparklers | Napkins
    What do you call a shape with eight sides? | Octagon | Hexagon | Pentagon | Decagon
    Which of these is the fastest? | Cheetah | Tortoise | Snail | Sloth
    In which sport would you hit a shuttlecock? | Badminton | Tennis | Squash | Golf
  ` },
  t2: { name: "Tier 2 (rungs 4-6)", questions: `
    What is the capital of France? | Paris | Lyon | Marseille | Nice
    Which planet is known as the Red Planet? | Mars | Jupiter | Saturn | Mercury
    How many continents are there on Earth? | Seven | Five | Six | Eight
    What is the largest ocean on Earth? | Pacific | Atlantic | Indian | Arctic
    Who wrote "Romeo and Juliet"? | William Shakespeare | Charles Dickens | Jane Austen | Oscar Wilde
    What is the chemical symbol for water? | H2O | CO2 | O2 | NaCl
    How many players are on the pitch for one side in a football (soccer) match? | 11 | 10 | 9 | 12
    What is the tallest animal in the world? | Giraffe | Elephant | Ostrich | Camel
    In which country are the pyramids of Giza? | Egypt | Mexico | Peru | Greece
    What gas do plants take in from the air to make food? | Carbon dioxide | Oxygen | Nitrogen | Helium
    What is the largest planet in our solar system? | Jupiter | Saturn | Neptune | Earth
    Which country is home to the kangaroo? | Australia | South Africa | Brazil | India
    How many sides does a hexagon have? | Six | Five | Seven | Eight
    What is the boiling point of water at sea level in Celsius? | 100 degrees | 90 degrees | 212 degrees | 50 degrees
    Who painted the Mona Lisa? | Leonardo da Vinci | Michelangelo | Pablo Picasso | Vincent van Gogh
    What is the capital of the United Kingdom? | London | Manchester | Edinburgh | Birmingham
    Which instrument has 88 keys on a standard model? | Piano | Organ | Accordion | Harp
    What is the hardest natural substance? | Diamond | Gold | Iron | Quartz
    In which sport do players use a puck? | Ice hockey | Rugby | Cricket | Polo
    Which ocean lies between Europe and North America? | Atlantic | Pacific | Indian | Southern
    What is the main language spoken in Brazil? | Portuguese | Spanish | English | French
    How many players are there in a basketball team on court at once? | Five | Six | Seven | Four
    What is the name of Harry Potter's owl? | Hedwig | Errol | Scabbers | Crookshanks
    What is the largest mammal on Earth? | Blue whale | African elephant | Giraffe | Sperm whale
    What is the capital of Italy? | Rome | Milan | Florence | Venice
    In which year did World War II end? | 1945 | 1918 | 1939 | 1950
    What do you call an animal that only eats plants? | Herbivore | Carnivore | Omnivore | Insectivore
    Which country gave the Statue of Liberty to the USA? | France | United Kingdom | Spain | Italy
    How many strings does a standard guitar have? | Six | Four | Five | Eight
    What is the smallest prime number? | 2 | 1 | 3 | 0
    Which famous ship sank on its maiden voyage in 1912? | Titanic | Lusitania | Mary Rose | Endeavour
    What is the currency of Japan? | Yen | Won | Yuan | Ringgit
    Which bird is the symbol of peace? | Dove | Eagle | Swan | Owl
    Who is the author of the Harry Potter books? | J.K. Rowling | Roald Dahl | C.S. Lewis | Philip Pullman
    How many degrees are in a right angle? | 90 | 180 | 45 | 360
    What is the name of the fairy in Peter Pan? | Tinker Bell | Cinderella | Wendy | Ariel
    Which organ pumps blood around the body? | Heart | Liver | Lungs | Kidney
    What is the longest river in South America? | Amazon | Orinoco | Paraná | Magdalena
    In which city is the Eiffel Tower? | Paris | Rome | Berlin | Brussels
    How many legs does an insect have? | Six | Eight | Four | Ten
    Which video game series features Master Chief? | Halo | Gears of War | Destiny | Call of Duty
    Which metal is liquid at room temperature? | Mercury | Lead | Tin | Aluminium
    What is the national animal of Scotland? | Unicorn | Lion | Stag | Eagle
    What is 12 times 12? | 144 | 124 | 132 | 154
    Which of these is the closest star to Earth? | The Sun | Sirius | Polaris | Proxima Centauri
    What colour is chlorophyll? | Green | Red | Yellow | Blue
    Which country is famous for tulips and windmills? | The Netherlands | Belgium | Denmark | Switzerland
    Who was the first person to walk on the Moon? | Neil Armstrong | Buzz Aldrin | Yuri Gagarin | Michael Collins
    How many teeth does a typical adult human have? | 32 | 28 | 36 | 24
    What do you call a word that means the opposite of another word? | Antonym | Synonym | Homophone | Acronym
    In which game do you build with blocks and fight off mobs at night? | Minecraft | Fortnite | Tetris | Roblox Racing
    Which superhero is also known as the Dark Knight? | Batman | Superman | Iron Man | Spider-Man
    What is the capital of Spain? | Madrid | Barcelona | Seville | Lisbon
    What is the largest desert in the world, including polar deserts? | Antarctic | Sahara | Gobi | Arabian
    What is the largest hot desert in the world? | Sahara | Gobi | Kalahari | Atacama
    Which planet has the most famous set of rings? | Saturn | Mars | Venus | Mercury
    What is the freezing point of water in Fahrenheit? | 32 degrees | 0 degrees | 100 degrees | 212 degrees
    Which famous detective lived at 221B Baker Street? | Sherlock Holmes | Hercule Poirot | Miss Marple | Inspector Morse
    How many sides does a pentagon have? | Five | Six | Four | Seven
    Which country has the largest population in the world, as of 2023 estimates? | India | China | USA | Indonesia
    What do you call molten rock that flows out of a volcano? | Lava | Magma crust | Ash | Basalt dust
    In tennis, what is a score of zero called? | Love | Nil | Duck | Zero point
    What is the name of the toy cowboy in Toy Story? | Woody | Buzz | Jessie | Rex
    What is the main ingredient in hummus? | Chickpeas | Lentils | Kidney beans | Peas
    Which bone protects the brain? | Skull | Ribcage | Spine | Pelvis
    In which country did the Olympic Games begin? | Greece | Italy | Egypt | France
    What is the capital of Germany? | Berlin | Munich | Hamburg | Frankfurt
    Which of these is a mammal? | Dolphin | Shark | Octopus | Tuna
    How many years are there in a century? | 100 | 10 | 1000 | 50
    Which planet is closest to the Sun? | Mercury | Venus | Earth | Mars
    Which musical term means "very loud"? | Fortissimo | Pianissimo | Allegro | Adagio
    Who invented the telephone, according to the 1876 patent? | Alexander Graham Bell | Thomas Edison | Nikola Tesla | Guglielmo Marconi
    What is a young sheep called? | Lamb | Kid | Calf | Cub
    What is the capital of Japan? | Tokyo | Kyoto | Osaka | Seoul
    What is the name of the galaxy we live in? | The Milky Way | Andromeda | Triangulum | Whirlpool
    What is the largest country in the world by area? | Russia | Canada | China | USA
    What type of animal is a Komodo dragon? | Lizard | Snake | Crocodile | Dinosaur
    What does "www" stand for in a web address? | World Wide Web | Wide Web World | Web World Wide | World Web Window
    Which fruit is dried to make a raisin? | Grape | Plum | Apricot | Fig
    How many players are on a volleyball team on court at once? | Six | Five | Seven | Four
    What is the main gas found in the air we breathe? | Nitrogen | Oxygen | Carbon dioxide | Argon
    In which city is the Colosseum? | Rome | Athens | Naples | Istanbul
    What are the three primary colours of light? | Red, green and blue | Red, yellow and blue | Cyan, magenta and yellow | Red, orange and violet
    Who is the main character in The Legend of Zelda games? | Link | Zelda | Ganon | Epona
  ` },
  t3: { name: "Tier 3 (rungs 7-9)", questions: `
    What is the capital of Australia? | Canberra | Sydney | Melbourne | Perth
    What is the chemical symbol for gold? | Au | Ag | Gd | Go
    Who painted "The Starry Night"? | Vincent van Gogh | Claude Monet | Salvador Dalí | Paul Cézanne
    In which year did the Berlin Wall fall? | 1989 | 1991 | 1985 | 1979
    What is the square root of 144? | 12 | 14 | 11 | 16
    Which planet has the shortest day in our solar system? | Jupiter | Mercury | Earth | Uranus
    Which element has the atomic number 1? | Hydrogen | Helium | Oxygen | Carbon
    Who wrote "Pride and Prejudice"? | Jane Austen | Charlotte Brontë | Emily Brontë | George Eliot
    What is the capital of Canada? | Ottawa | Toronto | Vancouver | Montreal
    In which country is the city of Marrakesh? | Morocco | Egypt | Tunisia | Algeria
    What is the longest bone in the human body? | Femur | Tibia | Humerus | Spine
    Which composer wrote the "Moonlight Sonata"? | Ludwig van Beethoven | Wolfgang Amadeus Mozart | Frédéric Chopin | Johann Sebastian Bach
    How many bones are in the adult human body? | 206 | 186 | 226 | 256
    What is the smallest country in the world by area? | Vatican City | Monaco | San Marino | Liechtenstein
    Which language has the most native speakers in the world? | Mandarin Chinese | English | Spanish | Hindi
    What was the name of the first artificial satellite, launched in 1957? | Sputnik 1 | Explorer 1 | Vostok 1 | Telstar
    In which sport would you perform a "slam dunk"? | Basketball | Volleyball | Netball | Handball
    Which blood type is known as the universal donor for red blood cells? | O negative | AB positive | A positive | B negative
    Who was the first woman to win a Nobel Prize? | Marie Curie | Rosalind Franklin | Ada Lovelace | Florence Nightingale
    What is the capital of Turkey? | Ankara | Istanbul | Izmir | Antalya
    What is the largest organ of the human body? | Skin | Liver | Brain | Lungs
    What is the name of the longest river in Africa? | Nile | Congo | Niger | Zambezi
    Which famous scientist developed the theory of general relativity? | Albert Einstein | Isaac Newton | Niels Bohr | Stephen Hawking
    How many players are on a rugby union team on the pitch? | 15 | 13 | 11 | 12
    In the Lord of the Rings, what is the name of the volcano where the Ring must be destroyed? | Mount Doom | Weathertop | Erebor | Caradhras
    Which country invented paper, according to most historians? | China | Egypt | Greece | India
    What is the hottest planet in our solar system? | Venus | Mercury | Mars | Jupiter
    Which country hosted the 2016 Summer Olympics? | Brazil | China | United Kingdom | Japan
    What is the largest island in the world (not counting continents)? | Greenland | New Guinea | Borneo | Madagascar
    Which artist painted the ceiling of the Sistine Chapel? | Michelangelo | Raphael | Leonardo da Vinci | Donatello
    What is the name for a baby kangaroo? | Joey | Kit | Pup | Cub
    In which country would you find Machu Picchu? | Peru | Bolivia | Chile | Ecuador
    What does DNA stand for? | Deoxyribonucleic acid | Dinitrogen acid | Dual nucleic arrangement | Deoxyribose nitrate
    What type is the Pokémon Charizard? | Fire and Flying | Fire and Dragon | Dragon and Flying | Fire only
    In what year did the first iPhone go on sale? | 2007 | 2005 | 2009 | 2010
    Which mountain range contains Mount Everest? | Himalayas | Andes | Alps | Karakoram
    What is the currency of Switzerland? | Swiss franc | Euro | Swiss mark | Krone
    Who directed the film "Jurassic Park" (1993)? | Steven Spielberg | James Cameron | George Lucas | Ridley Scott
    Which planet was reclassified as a dwarf planet in 2006? | Pluto | Ceres | Eris | Neptune
    How many hearts does an octopus have? | Three | One | Two | Four
    What is the main ingredient of traditional Japanese miso? | Soybeans | Rice flour | Seaweed | Fish
    What is the capital of New Zealand? | Wellington | Auckland | Christchurch | Dunedin
    In music, how many lines are there on a standard staff (stave)? | Five | Four | Six | Seven
    Which English king had six wives? | Henry VIII | Henry VII | Edward VI | Richard III
    Which country is the largest producer of coffee in the world? | Brazil | Colombia | Vietnam | Ethiopia
    What is the name of the force that keeps planets in orbit around the Sun? | Gravity | Magnetism | Friction | Inertia
    Which is the only continent with no native ants? | Antarctica | Australia | Europe | South America
    What was the name of the ship Charles Darwin sailed on? | HMS Beagle | HMS Victory | HMS Endeavour | HMS Bounty
    Who wrote "1984"? | George Orwell | Aldous Huxley | Ray Bradbury | H.G. Wells
    In which video game do you play as a courier who survives being shot in the head in the Mojave Desert? | Fallout: New Vegas | Red Dead Redemption | Borderlands | Far Cry 5
    What is the most common element in the Earth's crust? | Oxygen | Silicon | Iron | Aluminium
    How many keys of the piano are black, on a standard 88-key piano? | 36 | 32 | 40 | 52
    What is the name of the bear in "The Jungle Book"? | Baloo | Bagheera | Shere Khan | Kaa
    What is the name of the sea between Italy and the Balkans? | Adriatic Sea | Aegean Sea | Ionian Sea | Tyrrhenian Sea
    In which year did the Titanic sink? | 1912 | 1905 | 1915 | 1921
    Who was the Greek god of the sea? | Poseidon | Zeus | Hades | Apollo
    Which vitamin does the body make when skin is exposed to sunlight? | Vitamin D | Vitamin C | Vitamin A | Vitamin B12
    What is the largest moon of Saturn? | Titan | Europa | Ganymede | Enceladus
    What is the largest moon in our solar system? | Ganymede | Titan | Callisto | The Moon
    Which city was the capital of Japan before Tokyo? | Kyoto | Osaka | Nara | Kobe
    What is a group of crows called? | A murder | A flock | A parliament | A gaggle
    Which famous physicist wrote "A Brief History of Time"? | Stephen Hawking | Carl Sagan | Richard Feynman | Brian Cox
    What is the name of the bone in the upper arm? | Humerus | Radius | Ulna | Femur
    What is the official language of Argentina? | Spanish | Portuguese | Italian | English
    Which gas makes up most of the Sun? | Hydrogen | Helium | Oxygen | Carbon
    In which year did Queen Elizabeth II come to the throne? | 1952 | 1947 | 1953 | 1936
    Which of these countries is landlocked? | Switzerland | Portugal | Greece | Denmark
    In which city would you find the Brandenburg Gate? | Berlin | Munich | Vienna | Prague
    How many minutes are in a full day? | 1,440 | 1,200 | 1,600 | 2,400
    Which Shakespeare play features the line "To be, or not to be"? | Hamlet | Macbeth | Othello | King Lear
    What is the name of the computer that beat Garry Kasparov at chess in 1997? | Deep Blue | Watson | AlphaZero | HAL
    What is the capital of Egypt? | Cairo | Alexandria | Giza | Luxor
    What is the speed of light, approximately, in kilometres per second? | 300,000 | 30,000 | 3,000,000 | 150,000
    Which Roman emperor is said to have "fiddled while Rome burned"? | Nero | Caligula | Augustus | Hadrian
    What is the name of the deepest known point in the world's oceans? | Challenger Deep | Puerto Rico Trench | Java Trench | Tonga Deep
    Which chess piece can only move diagonally? | Bishop | Rook | Knight | Queen
    What is the capital of South Korea? | Seoul | Busan | Pyongyang | Incheon
    What is the name of the scale used to measure the hardness of minerals? | Mohs scale | Richter scale | Kelvin scale | Beaufort scale
    Which country gifted the UK the Christmas tree that stands in Trafalgar Square each year? | Norway | Sweden | Denmark | Finland
    How many players are on a cricket team? | 11 | 9 | 12 | 13
  ` },
  t4: { name: "Tier 4 (rungs 10-12)", questions: `
    What is the capital of Kazakhstan? | Astana | Almaty | Tashkent | Bishkek
    Which element has the chemical symbol "K"? | Potassium | Krypton | Calcium | Phosphorus
    In which year did Christopher Columbus first reach the Americas? | 1492 | 1488 | 1502 | 1519
    Who composed "The Four Seasons"? | Antonio Vivaldi | Johann Sebastian Bach | George Frideric Handel | Joseph Haydn
    What is the only mammal capable of true sustained flight? | Bat | Flying squirrel | Sugar glider | Colugo
    Which planet has a moon called Triton? | Neptune | Uranus | Saturn | Jupiter
    What is the name of the bone commonly called the collarbone? | Clavicle | Scapula | Sternum | Patella
    Which treaty ended World War I with Germany? | Treaty of Versailles | Treaty of Paris | Treaty of Ghent | Treaty of Utrecht
    Who wrote "One Hundred Years of Solitude"? | Gabriel García Márquez | Isabel Allende | Jorge Luis Borges | Mario Vargas Llosa
    What is the most abundant gas in Earth's atmosphere after nitrogen and oxygen? | Argon | Carbon dioxide | Neon | Helium
    Which artist is famous for the painting "The Persistence of Memory" with melting clocks? | Salvador Dalí | René Magritte | Joan Miró | Max Ernst
    What is the capital of Canada's province of British Columbia? | Victoria | Vancouver | Kelowna | Surrey
    Which ancient wonder stood in the harbour of Rhodes? | The Colossus | The Lighthouse | The Mausoleum | The Hanging Gardens
    How many elements are in the periodic table as of 2024? | 118 | 108 | 112 | 124
    Which country has the most time zones, counting overseas territories? | France | Russia | USA | United Kingdom
    In which year did the Battle of Hastings take place? | 1066 | 1086 | 1016 | 1106
    What is the name of the layer of the atmosphere closest to the Earth? | Troposphere | Stratosphere | Mesosphere | Thermosphere
    Who was the first emperor of a unified China? | Qin Shi Huang | Kublai Khan | Sun Yat-sen | Liu Bang
    What is the SI unit of electrical resistance? | Ohm | Volt | Ampere | Watt
    Which country is home to the ancient city of Petra? | Jordan | Israel | Syria | Lebanon
    In what year did the Chernobyl nuclear disaster happen? | 1986 | 1979 | 1991 | 1984
    Who wrote the opera "The Magic Flute"? | Wolfgang Amadeus Mozart | Giuseppe Verdi | Richard Wagner | Giacomo Puccini
    What is the largest lake in Africa by area? | Lake Victoria | Lake Tanganyika | Lake Malawi | Lake Chad
    What is the name of the protein that carries oxygen in red blood cells? | Haemoglobin | Insulin | Keratin | Collagen
    Which planet rotates on its side, with an axial tilt of about 98 degrees? | Uranus | Neptune | Saturn | Venus
    Who was the British Prime Minister at the start of World War II in 1939? | Neville Chamberlain | Winston Churchill | Clement Attlee | Stanley Baldwin
    What is the capital of Nigeria? | Abuja | Lagos | Kano | Ibadan
    Which Greek letter is used as the symbol for the ratio of a circle's circumference to its diameter? | Pi | Sigma | Theta | Omega
    What is the main language of Iran? | Persian | Arabic | Turkish | Urdu
    In which city did the 1992 Summer Olympics take place? | Barcelona | Atlanta | Seoul | Sydney
    Which novel begins with "Call me Ishmael"? | Moby-Dick | Treasure Island | The Old Man and the Sea | Robinson Crusoe
    What is the hardest bone-like substance in the human body? | Tooth enamel | Femur bone | Skull bone | Cartilage
    How many chambers does a human heart have? | Four | Two | Three | Six
    What is the name of the strait that separates Asia from North America? | Bering Strait | Strait of Gibraltar | Strait of Hormuz | Davis Strait
    Which famous ship did Sir Francis Drake sail around the world? | Golden Hind | Mayflower | Santa Maria | Endeavour
    What is the chemical symbol for iron? | Fe | Ir | In | Fr
    Who painted "Girl with a Pearl Earring"? | Johannes Vermeer | Rembrandt | Jan van Eyck | Frans Hals
    Which country was formerly known as Ceylon? | Sri Lanka | Myanmar | Thailand | Bangladesh
    Which country was formerly known as Burma? | Myanmar | Cambodia | Laos | Nepal
    In computing, how many bits are in a byte? | Eight | Four | Sixteen | Ten
    What is the longest river in Europe? | Volga | Danube | Rhine | Dnieper
    Who discovered penicillin in 1928? | Alexander Fleming | Louis Pasteur | Joseph Lister | Edward Jenner
    What is the national language of Pakistan? | Urdu | Punjabi | Hindi | Pashto
    Which planet has the Great Red Spot? | Jupiter | Mars | Saturn | Neptune
    In which year did the Wright brothers make their first powered flight? | 1903 | 1899 | 1908 | 1911
    What is the capital of Vietnam? | Hanoi | Ho Chi Minh City | Da Nang | Hue
    Which composer became deaf but continued to write music, including his Ninth Symphony? | Ludwig van Beethoven | Johannes Brahms | Franz Schubert | Gustav Mahler
    How many players are on a water polo team in the water at one time, including the goalkeeper? | Seven | Six | Eight | Five
    Which element is a diamond made of? | Carbon | Silicon | Quartz | Boron
    Which mountain is the tallest in Africa? | Mount Kilimanjaro | Mount Kenya | Mount Stanley | Ras Dashen
    What is the term for a word that reads the same backwards and forwards, like "level"? | Palindrome | Anagram | Homonym | Oxymoron
    Which empire was ruled by Montezuma II when the Spanish arrived? | Aztec | Inca | Maya | Olmec
    What is the capital of Chile? | Santiago | Valparaíso | Lima | La Paz
    In Greek mythology, who flew too close to the Sun on wings of wax and feathers? | Icarus | Daedalus | Perseus | Theseus
    Which planet's moon Europa is thought to have an ocean under its ice? | Jupiter | Saturn | Neptune | Uranus
    What is the largest species of shark? | Whale shark | Great white shark | Basking shark | Tiger shark
    Who was the first person to reach the South Pole, in 1911? | Roald Amundsen | Robert Falcon Scott | Ernest Shackleton | Edmund Hillary
    What is the unit of frequency equal to one cycle per second? | Hertz | Joule | Newton | Pascal
    Which band released the album "The Dark Side of the Moon"? | Pink Floyd | Led Zeppelin | The Beatles | Queen
    Which planet is known as the Morning Star or Evening Star? | Venus | Mercury | Mars | Jupiter
    What is the capital of Hungary? | Budapest | Bucharest | Belgrade | Bratislava
    Which human organ produces insulin? | Pancreas | Liver | Kidney | Spleen
    In which year did the French Revolution begin? | 1789 | 1776 | 1799 | 1815
    In which city is the Alhambra palace? | Granada | Seville | Córdoba | Toledo
    Who wrote "The Canterbury Tales"? | Geoffrey Chaucer | John Milton | Edmund Spenser | William Langland
    What is the smallest bone in the human body? | Stapes | Incus | Malleus | Coccyx
    Which country has won the most FIFA men's World Cups? | Brazil | Germany | Italy | Argentina
    What is the name of the galaxy nearest to the Milky Way that is visible to the naked eye from the Northern Hemisphere? | Andromeda | Triangulum | Sombrero | Pinwheel
    What is the chemical formula for table salt? | NaCl | KCl | NaOH | CaCl2
    Which artist cut off part of his own ear in 1888? | Vincent van Gogh | Paul Gauguin | Edvard Munch | Henri Matisse
    Which country's flag features a maple leaf? | Canada | Switzerland | Japan | Lebanon
    Which country's flag features a cedar tree? | Lebanon | Canada | Cyprus | Morocco
    In which year was the United Nations founded? | 1945 | 1919 | 1948 | 1950
    What do you call a number that is only divisible by 1 and itself? | Prime number | Perfect number | Square number | Even number
    Which English scientist is famous for his laws of motion and gravity? | Isaac Newton | Michael Faraday | Robert Hooke | James Clerk Maxwell
    What is the largest country in South America by area? | Brazil | Argentina | Peru | Colombia
    In which sport is the Ryder Cup contested? | Golf | Tennis | Cricket | Sailing
    What is the boiling point of water in Kelvin, at sea level? | 373 K | 273 K | 212 K | 100 K
  ` },
  t5: { name: "Tier 5 (rungs 13-15)", questions: `
    What is the capital of Bhutan? | Thimphu | Paro | Kathmandu | Punakha
    Which element has the highest melting point? | Tungsten | Titanium | Platinum | Osmium
    Who was the first woman to fly solo across the Atlantic Ocean? | Amelia Earhart | Amy Johnson | Bessie Coleman | Jacqueline Cochran
    In which year was the Magna Carta sealed? | 1215 | 1066 | 1265 | 1314
    What is the rarest naturally occurring blood type of these four in the ABO and Rh system? | AB negative | O negative | B negative | A negative
    Which philosopher wrote "Critique of Pure Reason"? | Immanuel Kant | Friedrich Nietzsche | G.W.F. Hegel | Arthur Schopenhauer
    What is the only letter that doesn't appear in any US state name? | Q | J | X | Z
    How many moons does Mars have? | Two | One | Zero | Four
    What is the name of Mars's larger moon? | Phobos | Deimos | Europa | Charon
    Which country has the longest coastline in the world? | Canada | Norway | Indonesia | Russia
    Who composed the ballet "The Rite of Spring"? | Igor Stravinsky | Pyotr Ilyich Tchaikovsky | Sergei Prokofiev | Maurice Ravel
    What is the capital of Mongolia? | Ulaanbaatar | Almaty | Erdenet | Bishkek
    Which Roman god gives his name to the month of March? | Mars | Janus | Juno | Jupiter
    Which Roman god gives his name to January? | Janus | Jupiter | Juno | Mars
    In which year did the Western Roman Empire fall, by the traditional date? | 476 AD | 410 AD | 330 AD | 1453 AD
    In what year did Constantinople fall to the Ottomans? | 1453 | 1492 | 1389 | 1517
    Who wrote "Things Fall Apart"? | Chinua Achebe | Wole Soyinka | Ngũgĩ wa Thiong'o | Ben Okri
    What is the name of the largest known volcano in the solar system? | Olympus Mons | Mauna Kea | Tharsis Tholus | Maxwell Montes
    What is the chemical symbol for tungsten? | W | Tu | Tg | Wo
    Which is the deepest lake in the world? | Lake Baikal | Lake Tanganyika | Caspian Sea | Lake Superior
    Who was the Roman emperor when Jesus was born, according to the Gospel of Luke? | Augustus | Tiberius | Nero | Julius Caesar
    What is the hardest known natural material after diamond, among these? | Corundum (sapphire and ruby) | Quartz | Topaz | Granite
    In what year did the Battle of Waterloo take place? | 1815 | 1805 | 1812 | 1821
    Who painted "The Garden of Earthly Delights"? | Hieronymus Bosch | Pieter Bruegel the Elder | Albrecht Dürer | Jan van Eyck
    Which country is the world's largest producer of vanilla? | Madagascar | Mexico | Indonesia | India
    What is the most abundant element in the universe? | Hydrogen | Helium | Oxygen | Carbon
    What is the name of the longest river in Asia? | Yangtze | Mekong | Ganges | Yellow River
    Which mathematician is known for his "Last Theorem", finally proved by Andrew Wiles in the 1990s? | Pierre de Fermat | Leonhard Euler | Carl Friedrich Gauss | Bernhard Riemann
    Which planet has the most known moons, as of 2024? | Saturn | Jupiter | Uranus | Neptune
    Who was the first Chancellor of a unified Germany, in 1871? | Otto von Bismarck | Kaiser Wilhelm I | Friedrich Ebert | Paul von Hindenburg
    What is the name for the study of fungi? | Mycology | Phycology | Bryology | Entomology
    Which novel by Mary Shelley was published in 1818? | Frankenstein | Dracula | The Vampyre | Carmilla
    In which country is the Atacama Desert, one of the driest places on Earth? | Chile | Peru | Argentina | Bolivia
    What is the SI base unit of luminous intensity? | Candela | Lumen | Lux | Watt
    Which ancient city was destroyed by the eruption of Mount Vesuvius in 79 AD, along with Herculaneum? | Pompeii | Ostia | Carthage | Paestum
    What is the capital of Burkina Faso? | Ouagadougou | Bamako | Niamey | Lomé
    Which chemical element is named after the Greek word for "stranger" or "foreign"? | Xenon | Krypton | Argon | Neon
    Who wrote "War and Peace"? | Leo Tolstoy | Fyodor Dostoevsky | Anton Chekhov | Ivan Turgenev
    Which strait connects the Mediterranean Sea and the Atlantic Ocean? | Strait of Gibraltar | Bosphorus | Strait of Messina | Dardanelles
    How many symphonies did Beethoven complete? | Nine | Seven | Eleven | Twelve
    What is the name of the smallest planet in our solar system? | Mercury | Mars | Pluto | Venus
    Which artist painted "Las Meninas"? | Diego Velázquez | Francisco Goya | El Greco | Bartolomé Murillo
    Which Apollo mission was the first to land humans on the Moon? | Apollo 11 | Apollo 8 | Apollo 12 | Apollo 13
    In which year was the first book teaching Esperanto published? | 1887 | 1905 | 1867 | 1920
    What is the capital of Slovenia? | Ljubljana | Zagreb | Bratislava | Maribor
    Which scientist first proposed that the Sun, not the Earth, is the centre of the solar system, in a book published in 1543? | Nicolaus Copernicus | Galileo Galilei | Johannes Kepler | Tycho Brahe
    What is the name of the dog that went to space aboard Sputnik 2 in 1957? | Laika | Belka | Strelka | Zvezdochka
    Which jazz musician was nicknamed "Satchmo"? | Louis Armstrong | Duke Ellington | Miles Davis | Dizzy Gillespie
    In which war was the Battle of Agincourt fought? | Hundred Years' War | Wars of the Roses | Thirty Years' War | English Civil War
    What is the name of the process by which a solid turns directly into a gas? | Sublimation | Condensation | Evaporation | Deposition
    Who wrote "The Divine Comedy"? | Dante Alighieri | Giovanni Boccaccio | Petrarch | Niccolò Machiavelli
    How long does light from the Sun take to reach Earth, roughly? | About 8 minutes | About 8 seconds | About 1 hour | About 80 minutes
    Which country has the world's highest capital city by elevation (seat of government)? | Bolivia | Ecuador | Nepal | Peru
    What is the name of the hormone that regulates sleep, made by the pineal gland? | Melatonin | Serotonin | Cortisol | Adrenaline
    Which island nation was formerly known as Formosa? | Taiwan | Sri Lanka | Madagascar | Hainan
    What is the largest internal organ in the human body? | Liver | Brain | Lungs | Small intestine
    Which composer wrote "The Ring of the Nibelung" cycle of operas? | Richard Wagner | Richard Strauss | Giuseppe Verdi | Hector Berlioz
    What is the name of the effect where a sound changes pitch as its source moves past you? | Doppler effect | Coriolis effect | Bernoulli effect | Hall effect
    Who was the first person to circumnavigate the globe as captain of the whole voyage, and survive it? | Francis Drake | Ferdinand Magellan | Juan Sebastián Elcano | James Cook
    Which is the oldest university in the English-speaking world? | University of Oxford | University of Cambridge | Harvard University | University of St Andrews
    What is the name for a group of owls? | A parliament | A murder | A congress | A pride
    Which element is the best conductor of electricity at room temperature? | Silver | Copper | Gold | Aluminium
    In which year was the Declaration of Independence of the United States signed? | 1776 | 1783 | 1787 | 1774
    What is the capital of Madagascar? | Antananarivo | Toamasina | Mahajanga | Port Louis
    Which famous computer scientist proposed a test for machine intelligence in 1950? | Alan Turing | John von Neumann | Claude Shannon | Charles Babbage
    Which Shakespeare play is set mainly in Elsinore castle? | Hamlet | Macbeth | King Lear | The Tempest
    What is the most common blood type in the world? | O positive | A positive | B positive | AB positive
    Which country has the most pyramids in the world? | Sudan | Egypt | Mexico | Peru
    What is the speed of sound in air at about 20 degrees Celsius, roughly? | 343 metres per second | 143 metres per second | 1,000 metres per second | 3,430 metres per second
    In what year did the first modern Olympic Games take place, in Athens? | 1896 | 1900 | 1888 | 1908
    Which river flows through Baghdad? | Tigris | Euphrates | Jordan | Nile
    How many bones are in the human hand, including the wrist? | 27 | 19 | 33 | 22
    Which ancient Greek mathematician is called the "father of geometry"? | Euclid | Pythagoras | Archimedes | Thales
    What is the name of the supercontinent that existed around 300 to 200 million years ago? | Pangaea | Gondwana | Laurasia | Rodinia
    Which country's national anthem has no official lyrics? | Spain | Italy | Portugal | Greece
    Who wrote the novel "Don Quixote"? | Miguel de Cervantes | Lope de Vega | Federico García Lorca | Jorge Luis Borges
    What is the half-life of carbon-14, roughly? | About 5,730 years | About 573 years | About 57,300 years | About 50 years
    What is the term for animals that are active at dawn and dusk? | Crepuscular | Nocturnal | Diurnal | Arboreal
  ` },
};
