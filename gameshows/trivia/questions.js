// Question packs for Clan Trivia. The game server reads this file too, so edit questions only here
// (then restart the game server so online rooms pick up the change).
//
// One question per line:   Question? | Right answer | Wrong answer | Wrong answer | Wrong answer
// The right answer always goes first; the game shuffles the order. 2 to 4 answers per question.
// Lines starting with # are ignored. Don't use the | or ` characters inside a question.
// Add a pack by copying a block: a short id, a name, and the questions between the ` marks.
window.TRIVIA_PACKS = {
  general: { name: "General knowledge", questions: `
    What is the capital of Australia? | Canberra | Sydney | Melbourne | Perth
    Which planet is known as the Red Planet? | Mars | Venus | Jupiter | Mercury
    How many continents are there? | 7 | 5 | 6 | 8
    What is the largest ocean on Earth? | Pacific | Atlantic | Indian | Arctic
    Which gas do plants take in from the air to make food? | Carbon dioxide | Oxygen | Nitrogen | Glucose
    Is glucose a gas? | No | yes | possible | could be 
    Who painted the Mona Lisa? | Leonardo da Vinci | Michelangelo | Raphael | Vincent van Gogh
    What is the chemical symbol for gold? | Au | Ag | Gd | Go
    How many sides does a hexagon have? | 6 | 5 | 7 | 8
    What is the hardest natural substance? | Diamond | Quartz | Iron | Granite
    What is the smallest prime number? | 2 | 1 | 3 | 0
    Which country gave the Statue of Liberty to the USA? | France | Britain | Spain | Italy
    At sea level, water boils at how many degrees Celsius? | 100 | 90 | 110 | 120
    How many minutes are in a day? | 1440 | 1240 | 1400 | 1600
    What is the largest mammal? | Blue whale | African elephant | Giraffe | Sperm whale
    In which year did the Titanic sink? | 1912 | 1905 | 1918 | 1923
    What is the square root of 144? | 12 | 14 | 11 | 16
    What is the main ingredient in guacamole? | Avocado | Tomato | Peas | Cucumber
    Which planet has the biggest, brightest rings? | Saturn | Jupiter | Uranus | Neptune
    How many players does a football (soccer) team have on the pitch? | 11 | 10 | 9 | 12
    Who wrote Romeo and Juliet? | William Shakespeare | Charles Dickens | Jane Austen | Mark Twain
    Water freezes at how many degrees Fahrenheit? | 32 | 0 | 16 | 40
    What is the capital of Japan? | Tokyo | Kyoto | Osaka | Hiroshima
    How many bones are in the adult human body? | 206 | 186 | 226 | 256
    What is the tallest mountain above sea level? | Mount Everest | K2 | Kilimanjaro | Mont Blanc
    Which organ pumps blood around the body? | Heart | Liver | Lungs | Kidneys
    What is 7 times 8? | 56 | 54 | 48 | 64
    What colour do you get by mixing blue and yellow paint? | Green | Purple | Orange | Brown
    What is the capital of Canada? | Ottawa | Toronto | Vancouver | Montreal
    Who was the first person to walk on the Moon? | Neil Armstrong | Buzz Aldrin | Yuri Gagarin | Michael Collins
    What is the largest planet in our solar system? | Jupiter | Saturn | Neptune | Earth
    What is the currency of Japan? | Yen | Won | Yuan | Ringgit
    How many hearts does an octopus have? | 3 | 1 | 2 | 8
    What is the largest hot desert in the world? | Sahara | Gobi | Kalahari | Arabian
    What is the capital of Italy? | Rome | Milan | Venice | Naples
    How many legs does a spider have? | 8 | 6 | 10 | 12
    What does www stand for in web addresses? | World Wide Web | Wide World Web | Web World Wide | World Web Wire
    Which metal is liquid at room temperature? | Mercury | Lead | Tin | Aluminium
    What is the largest country by area? | Russia | Canada | China | United States
    How many strings does a standard guitar have? | 6 | 4 | 5 | 7
    Roughly how fast does light travel? | 300,000 km a second | 30,000 km a second | 3,000 km a second | 3 million km a second
    Who came up with the theory of relativity? | Albert Einstein | Isaac Newton | Nikola Tesla | Stephen Hawking
    Which ocean lies between Africa and Australia? | Indian | Atlantic | Pacific | Southern
    How many days are in a leap year? | 366 | 365 | 364 | 360
    What is the capital of Egypt? | Cairo | Alexandria | Giza | Luxor
    Which bird is a common symbol of peace? | Dove | Eagle | Owl | Swan
    What is the largest organ of the human body? | Skin | Liver | Brain | Lungs
    Kangaroos are native to which country? | Australia | New Zealand | South Africa | Brazil
    In computing, what does CPU stand for? | Central Processing Unit | Computer Power Unit | Central Program Utility | Core Processing Unit
    What is the capital of Spain? | Madrid | Barcelona | Seville | Valencia
    How many degrees are in a right angle? | 90 | 45 | 180 | 100
    Which planet is closest to the Sun? | Mercury | Venus | Mars | Earth
    Who described the laws of motion and universal gravitation in 1687? | Isaac Newton | Galileo Galilei | Albert Einstein | Charles Darwin
    What is the national animal of Scotland? | Unicorn | Lion | Red deer | Golden eagle
    How many colours are traditionally named in a rainbow? | 7 | 6 | 5 | 8
    Which blood type is known as the universal donor? | O negative | AB positive | A negative | B positive
    What is the capital of Germany? | Berlin | Munich | Frankfurt | Hamburg
    How many sides does an octagon have? | 8 | 6 | 10 | 12
    Which famous ship's captain hunted the white whale Moby Dick? | Captain Ahab | Captain Hook | Captain Nemo | Captain Flint
    How many hours are in a week? | 168 | 144 | 172 | 186
    Which country invented pizza as we know it today? | Italy | Greece | France | USA

    # Geography
    What is the capital of France? | Paris | Lyon | Marseille | Nice
    What is the capital of Norway? | Oslo | Bergen | Stockholm | Helsinki
    What is the capital of Portugal? | Lisbon | Porto | Madrid | Faro
    What is the capital of Brazil? | Brasília | Rio de Janeiro | São Paulo | Salvador
    What is the capital of Argentina? | Buenos Aires | Córdoba | Santiago | Montevideo
    What is the capital of Turkey? | Ankara | Istanbul | Izmir | Antalya
    What is the capital of New Zealand? | Wellington | Auckland | Christchurch | Queenstown
    What is the capital of South Korea? | Seoul | Busan | Incheon | Pyongyang
    What is the capital of Ireland? | Dublin | Cork | Galway | Belfast
    What is the capital of Scotland? | Edinburgh | Glasgow | Aberdeen | Dundee
    What is the capital of Wales? | Cardiff | Swansea | Newport | Bangor
    What is the capital of Greece? | Athens | Thessaloniki | Sparta | Corinth
    What is the capital of the Netherlands? | Amsterdam | Rotterdam | The Hague | Utrecht
    What is the capital of Switzerland? | Bern | Zurich | Geneva | Basel
    What is the capital of Kenya? | Nairobi | Mombasa | Kampala | Addis Ababa
    What is the capital of India? | New Delhi | Mumbai | Kolkata | Bangalore
    What is the capital of Mexico? | Mexico City | Guadalajara | Cancún | Monterrey
    What is the capital of Poland? | Warsaw | Kraków | Gdańsk | Prague
    Which is the longest river in Europe? | Volga | Danube | Rhine | Thames
    Which is the longest river in the United Kingdom? | Severn | Thames | Trent | Tyne
    Which country has the most people? | India | China | United States | Indonesia
    Which is the smallest country in the world by area? | Vatican City | Monaco | San Marino | Malta
    Which is the largest island in the world? | Greenland | Australia | Borneo | Madagascar
    Mount Kilimanjaro is in which country? | Tanzania | Kenya | Uganda | Ethiopia
    The Great Barrier Reef lies off the coast of which country? | Australia | Indonesia | Philippines | Fiji
    Which country is shaped like a boot? | Italy | Greece | Chile | Portugal
    Which river flows through Paris? | Seine | Loire | Rhône | Thames
    Which river flows through London? | Thames | Severn | Mersey | Avon
    Which river flows through Egypt? | Nile | Congo | Niger | Zambezi
    The Andes mountain range is on which continent? | South America | Africa | Asia | Europe
    In which country would you find the ancient city of Machu Picchu? | Peru | Mexico | Bolivia | Chile
    In which city is the Colosseum? | Rome | Athens | Naples | Istanbul
    Which country has the most islands? | Sweden | Indonesia | Philippines | Japan
    Which US state is the largest by area? | Alaska | Texas | California | Montana
    Which ocean is the smallest? | Arctic | Indian | Southern | Atlantic
    Which country does the island of Sicily belong to? | Italy | Greece | Malta | Spain
    How many states are there in the USA? | 50 | 48 | 52 | 51
    What is the deepest point in the world's oceans? | Mariana Trench | Puerto Rico Trench | Java Trench | Tonga Trench
    Which line of latitude runs round the middle of the Earth? | Equator | Tropic of Cancer | Prime Meridian | Arctic Circle
    Which city is known as the Big Apple? | New York | Los Angeles | Chicago | Boston

    # Science and nature
    What is the chemical symbol for iron? | Fe | Ir | In | F
    What is the chemical symbol for sodium? | Na | So | Sd | S
    What is the chemical symbol for silver? | Ag | Si | Sv | Au
    What is the most common gas in the Earth's air? | Nitrogen | Oxygen | Carbon dioxide | Argon
    Which planet is the hottest in our solar system? | Venus | Mercury | Mars | Jupiter
    Which planet spins on its side? | Uranus | Neptune | Saturn | Mars
    How many planets are in our solar system? | 8 | 9 | 7 | 10
    What is the name of the galaxy we live in? | Milky Way | Andromeda | Whirlpool | Sombrero
    How long does light from the Sun take to reach Earth, roughly? | 8 minutes | 8 seconds | 1 hour | 1 day
    What force keeps us on the ground? | Gravity | Magnetism | Friction | Inertia
    What do bees make? | Honey | Silk | Wax paper | Milk
    What is the fastest land animal? | Cheetah | Lion | Pronghorn | Greyhound
    What is the tallest animal? | Giraffe | Elephant | Ostrich | Moose
    Which animal is known as the king of the jungle? | Lion | Tiger | Gorilla | Elephant
    How many legs does an insect have? | 6 | 8 | 4 | 10
    A baby kangaroo is called a what? | Joey | Cub | Kid | Pup
    A group of lions is called a what? | Pride | Pack | Herd | Flock
    What is a male duck called? | Drake | Gander | Cob | Buck
    Which bird can fly backwards? | Hummingbird | Swallow | Kingfisher | Sparrow
    What is the largest bird in the world? | Ostrich | Emu | Albatross | Condor
    Which mammal can truly fly? | Bat | Flying squirrel | Sugar glider | Flying lemur
    Spiders belong to which group of animals? | Arachnids | Insects | Crustaceans | Reptiles
    What do caterpillars turn into? | Butterflies or moths | Beetles | Dragonflies | Bees
    How many teeth does an adult human usually have? | 32 | 28 | 30 | 36
    Which part of the body has the smallest bone? | Ear | Toe | Finger | Nose
    Which vitamin does your skin make in sunlight? | Vitamin D | Vitamin C | Vitamin A | Vitamin B12
    Which organ cleans your blood and makes urine? | Kidneys | Liver | Lungs | Stomach
    What is the normal human body temperature in Celsius, roughly? | 37 | 35 | 39 | 40
    What does DNA carry? | Genetic information | Oxygen | Electricity | Hormones only
    What kind of animal is a Komodo dragon? | Lizard | Snake | Crocodile | Dinosaur
    Which gas do humans breathe out more of than they breathe in? | Carbon dioxide | Oxygen | Nitrogen | Hydrogen
    What is the centre of an atom called? | Nucleus | Electron | Proton shell | Core cloud
    What is the boiling point of water in Fahrenheit at sea level? | 212 | 100 | 180 | 220
    Which colour has the longest wavelength of visible light? | Red | Violet | Green | Blue
    What does a thermometer measure? | Temperature | Air pressure | Humidity | Wind speed
    What shape is a snowflake usually? | Six-sided | Four-sided | Eight-sided | Round
    Which planet has a moon called Titan? | Saturn | Jupiter | Neptune | Mars
    What is the Earth's natural satellite called? | The Moon | Phobos | Europa | Titan
    What is a scientist who studies rocks called? | Geologist | Biologist | Astronomer | Botanist

    # History
    In which year did World War II end? | 1945 | 1944 | 1946 | 1939
    In which year did World War I begin? | 1914 | 1912 | 1916 | 1918
    In which year did humans first land on the Moon? | 1969 | 1965 | 1972 | 1959
    In which year did the Berlin Wall fall? | 1989 | 1991 | 1985 | 1979
    Who was the first President of the United States? | George Washington | Abraham Lincoln | Thomas Jefferson | John Adams
    Which ancient people built the pyramids at Giza? | Egyptians | Romans | Greeks | Persians
    Who was the first person to travel into space? | Yuri Gagarin | Neil Armstrong | Alan Shepard | John Glenn
    Which ship carried the Pilgrims to America in 1620? | Mayflower | Endeavour | Santa Maria | Golden Hind
    Which empire was ruled by Julius Caesar? | Roman | Greek | Ottoman | Persian
    Who was the British prime minister for most of World War II? | Winston Churchill | Neville Chamberlain | Clement Attlee | Margaret Thatcher
    Which British queen reigned for 70 years? | Elizabeth II | Victoria | Elizabeth I | Anne
    Who is credited with inventing the telephone? | Alexander Graham Bell | Thomas Edison | Nikola Tesla | Guglielmo Marconi
    Who invented the World Wide Web? | Tim Berners-Lee | Bill Gates | Steve Jobs | Alan Turing
    Which famous wall was built across northern England by the Romans? | Hadrian's Wall | Offa's Dyke | The Antonine Wall | The Long Wall
    Who painted the ceiling of the Sistine Chapel? | Michelangelo | Leonardo da Vinci | Raphael | Botticelli
    In which country did the Olympic Games begin? | Greece | Italy | Egypt | France
    Who made the first successful powered aeroplane flight, in 1903? | The Wright brothers | The Montgolfier brothers | The Lumière brothers | The Grimm brothers
    Which civilisation built Machu Picchu? | Inca | Aztec | Maya | Olmec
    Who discovered penicillin? | Alexander Fleming | Louis Pasteur | Marie Curie | Joseph Lister
    Who was the first woman to win a Nobel Prize? | Marie Curie | Rosalind Franklin | Florence Nightingale | Ada Lovelace
    Who is often called the first computer programmer? | Ada Lovelace | Alan Turing | Grace Hopper | Charles Babbage

    # Maths and numbers
    What is 12 times 12? | 144 | 124 | 132 | 154
    What is 15% of 200? | 30 | 15 | 20 | 35
    How many seconds are in an hour? | 3600 | 360 | 6000 | 1200
    What is the next prime number after 7? | 11 | 9 | 13 | 10
    How many sides does a pentagon have? | 5 | 6 | 4 | 7
    What is the value of pi to two decimal places? | 3.14 | 3.41 | 3.12 | 3.16
    What is 2 to the power of 10? | 1024 | 1000 | 512 | 2048
    How many degrees are in a full circle? | 360 | 180 | 90 | 400
    What is the Roman numeral for 50? | L | C | D | X
    What is the Roman numeral for 100? | C | M | L | D
    How many zeros are in one million? | 6 | 5 | 7 | 9
    What is half of a quarter? | An eighth | A third | A sixth | A tenth
    How many centimetres are in a metre? | 100 | 10 | 1000 | 50
    How many grams are in a kilogram? | 1000 | 100 | 10 | 10,000
    What do the angles in a triangle add up to? | 180 degrees | 90 degrees | 360 degrees | 270 degrees
    How many weeks are in a year? | 52 | 48 | 50 | 56

    # Language, books and arts
    Who wrote Harry Potter? | J.K. Rowling | Roald Dahl | C.S. Lewis | J.R.R. Tolkien
    Who wrote The Lord of the Rings? | J.R.R. Tolkien | C.S. Lewis | George R.R. Martin | Terry Pratchett
    Who wrote Charlie and the Chocolate Factory? | Roald Dahl | Enid Blyton | David Walliams | Dr. Seuss
    Who wrote Pride and Prejudice? | Jane Austen | Charlotte Brontë | Emily Brontë | Mary Shelley
    Who wrote A Christmas Carol? | Charles Dickens | Lewis Carroll | Oscar Wilde | Thomas Hardy
    Who wrote Frankenstein? | Mary Shelley | Bram Stoker | Edgar Allan Poe | H.G. Wells
    In which book does a girl called Alice fall down a rabbit hole? | Alice's Adventures in Wonderland | The Wizard of Oz | Peter Pan | The Secret Garden
    Who painted The Starry Night? | Vincent van Gogh | Claude Monet | Pablo Picasso | Salvador Dalí
    How many letters are in the English alphabet? | 26 | 24 | 25 | 28
    What is the opposite of the word ancient? | Modern | Old | Antique | Historic
    How many strings does a violin usually have? | 4 | 5 | 6 | 3
    Which composer wrote the Moonlight Sonata? | Beethoven | Mozart | Bach | Chopin
    Which famous playwright wrote Hamlet? | William Shakespeare | Christopher Marlowe | Ben Jonson | Oscar Wilde
    What is a word that means the same as another word called? | Synonym | Antonym | Homophone | Acronym

    # Sport
    How many players are on a basketball team on the court? | 5 | 6 | 7 | 4
    How often are the Summer Olympic Games usually held? | Every 4 years | Every 2 years | Every 3 years | Every 5 years
    How many rings are on the Olympic flag? | 5 | 4 | 6 | 7
    In tennis, what is a score of zero called? | Love | Nil | Duck | Zero
    How many holes are played in a standard round of golf? | 18 | 9 | 12 | 20
    In which sport would you hit a shuttlecock? | Badminton | Squash | Table tennis | Tennis
    How long is a marathon, roughly? | 42 km | 26 km | 50 km | 32 km
    In snooker, which ball is worth the most points? | Black | Pink | Blue | Red
    How many players are on a rugby union team on the pitch? | 15 | 13 | 11 | 12
    Which country won the first football World Cup in 1930? | Uruguay | Brazil | Argentina | Italy
    In darts, what is the highest score with three darts? | 180 | 150 | 200 | 160
    How many points is a touchdown worth in American football? | 6 | 7 | 3 | 5
    What colour is the centre of an archery target? | Gold (yellow) | Red | Blue | Black
    In chess, which piece can jump over others? | Knight | Bishop | Rook | Queen

    # Food, everyday and miscellaneous
    Which fruit is known for keeping the doctor away? | Apple | Banana | Orange | Grape
    Sushi comes from which country? | Japan | China | Korea | Thailand
    Which nut is used to make marzipan? | Almond | Walnut | Cashew | Hazelnut
    What is the main ingredient of hummus? | Chickpeas | Lentils | Peas | Beans
    Which country is famous for maple syrup? | Canada | Norway | USA | Sweden
    Paella is a traditional dish from which country? | Spain | Italy | Mexico | Portugal
    What colour is a ripe banana? | Yellow | Green | Red | Orange
    Which vegetable is used to make chips? | Potato | Carrot | Parsnip | Turnip
    What is the main ingredient of bread? | Flour | Rice | Sugar | Oats
    How many pieces does each player start with in chess? | 16 | 12 | 20 | 18
    How many squares are on a chessboard? | 64 | 81 | 100 | 49
    How many cards are in a standard deck, without jokers? | 52 | 54 | 48 | 50
    How many dots are on a standard six-sided die in total? | 21 | 18 | 24 | 36
    What do you call a word that reads the same backwards, like level? | Palindrome | Anagram | Acronym | Homonym
    Which month has the fewest days? | February | April | June | November
    In which month is Halloween? | October | November | September | December
    How many months have 31 days? | 7 | 6 | 5 | 8
    Which is the first sign of the zodiac in the usual order? | Aries | Capricorn | Pisces | Leo
    What are the three primary colours of light? | Red, green and blue | Red, yellow and blue | Red, green and yellow | Cyan, magenta and yellow
    What does a compass needle point towards? | Magnetic north | The Sun | True south | The equator
    What does USB stand for? | Universal Serial Bus | United System Board | Universal Signal Bridge | User Service Bus
    In computing, what does RAM stand for? | Random Access Memory | Read And Modify | Rapid Access Module | Runtime Application Memory
    What is 1,024 megabytes? | 1 gigabyte | 1 terabyte | 1 kilobyte | 10 gigabytes
    Which company makes the iPhone? | Apple | Samsung | Google | Microsoft
    What does the abbreviation Wi-Fi let devices do? | Connect to a network wirelessly | Charge without a cable | Print in colour | Record sound
  ` },

  games: { name: "Video games", questions: `
    Which company created the Super Mario series? | Nintendo | Sega | Sony | Atari
    What is the name of Mario's brother? | Luigi | Wario | Toad | Yoshi
    Which princess does Mario usually rescue? | Peach | Daisy | Zelda | Rosalina
    What is the name of the spiky turtle king who fights Mario? | Bowser | Ganon | Wario | Kamek
    What is the name of Mario's green dinosaur friend? | Yoshi | Birdo | Rex | Dino
    In Super Mario games, which item makes Mario grow bigger? | Super Mushroom | Fire Flower | Super Star | 1-Up Mushroom
    In Mario Kart, which item chases down the racer in first place? | Spiny Shell | Red Shell | Banana | Bullet Bill
    Which company created Sonic the Hedgehog? | Sega | Nintendo | Capcom | Namco
    What does Sonic collect as he runs? | Gold rings | Coins | Stars | Gems
    What is the name of Sonic's two-tailed fox friend? | Tails | Knuckles | Shadow | Amy
    In Tetris, how many squares make up each falling piece? | 4 | 3 | 5 | 6
    In which country was Tetris first made? | Soviet Union | Japan | United States | United Kingdom
    Which Pokémon is number 1 in the National Pokédex? | Bulbasaur | Pikachu | Mew | Charmander
    What does Charmander evolve into first? | Charmeleon | Charizard | Dragonite | Ivysaur
    In Pokémon, which type is super effective against Grass? | Fire | Water | Ground | Electric
    Which game series stars the super soldier Master Chief? | Halo | Gears of War | Destiny | Call of Duty
    Which company makes the Xbox consoles? | Microsoft | Sony | Nintendo | Valve
    In which city is Grand Theft Auto V set? | Los Santos | Liberty City | Vice City | San Fierro
    Which game has you farming and making friends in Pelican Town? | Stardew Valley | Animal Crossing | Terraria | Harvest Moon
    In Animal Crossing, which tanuki sells you your island home? | Tom Nook | Isabelle | K.K. Slider | Blathers
    On which map is League of Legends usually played? | Summoner's Rift | Ascent | Dust II | Erangel
    Who is the Spartan warrior hero of the God of War series? | Kratos | Atreus | Ares | Zeus
    What is the name of the land in most Legend of Zelda games? | Hyrule | Termina | Tamriel | Azeroth
    Which game series is set in the world of Tamriel? | The Elder Scrolls | Fallout | The Witcher | Dragon Age
    Who is the monster-hunting hero of The Witcher games? | Geralt of Rivia | Ciri | Yennefer | Dandelion
    In which game series do survivors live in underground Vaults? | Fallout | Metro | BioShock | Borderlands
    In Rocket League, what do players drive while playing football? | Cars | Robots | Horses | Bikes
    Which 1972 Atari game, a simple bat-and-ball game, was the first big arcade hit? | Pong | Space Invaders | Asteroids | Breakout
    In which 1978 arcade game do rows of aliens march down the screen? | Space Invaders | Galaga | Asteroids | Defender
    In the original Donkey Kong arcade game, what does Donkey Kong throw? | Barrels | Bananas | Rocks | Coconuts
    What is the name of Nintendo's round pink hero who swallows enemies? | Kirby | Jigglypuff | Toad | Yoshi
    Which company publishes the Call of Duty games? | Activision | EA | Ubisoft | Valve
    In Fortnite, what is the shrinking danger zone called? | The Storm | The Gas | The Ring | The Fog
    In Portal, what is the name of the AI that runs the test chambers? | GLaDOS | HAL 9000 | SHODAN | Cortana
    In Portal, what treat are you promised at the end of the tests? | Cake | Pie | Ice cream | Cookies
    Which game series has the Animus, a machine for reliving ancestors' memories? | Assassin's Creed | Hitman | Dishonored | Far Cry
    Which company makes the Assassin's Creed games? | Ubisoft | EA | Activision | Square Enix
    Which fighting game series features Ryu and Chun-Li? | Street Fighter | Tekken | Mortal Kombat | Soulcalibur
    In which game do you play a goose causing trouble in a village? | Untitled Goose Game | Goat Simulator | Duck Game | Overcooked
    Which handheld console did Nintendo release in 1989? | Game Boy | Game Gear | Nintendo DS | Atari Lynx
    What does RPG stand for? | Role-playing game | Rapid play game | Real person game | Random points game
    In gaming, what does FPS stand for as a type of game? | First-person shooter | Fast player speed | Final power strike | Free play session
    What does MMO stand for? | Massively multiplayer online | Multi mode online | Many monsters online | Mega match online
    Which company makes the Resident Evil series? | Capcom | Konami | Square Enix | Sega
    In the Final Fantasy series, what are the big yellow birds you can ride? | Chocobos | Moogles | Cactuars | Tonberries
    In which game do you explore the underwater city of Rapture? | BioShock | Subnautica | Prey | Dead Space
    Which Nintendo console, released in 2006, brought in the motion-sensing Wii Remote? | Wii | GameCube | Switch | Nintendo 64
    Which company made the Half-Life games? | Valve | id Software | Bungie | Epic Games
    What is the name of the scientist hero of Half-Life? | Gordon Freeman | Isaac Clarke | Alyx Vance | Barney Calhoun
    Which game has you sneaking around as an agent known only as 47? | Hitman | Splinter Cell | Metal Gear Solid | Deus Ex
    In Minecraft, which mob sneaks up on you and explodes? | Creeper | Zombie | Enderman | Skeleton
    What do you need to throw to find a stronghold in Minecraft? | Eye of Ender | Ender Pearl | Blaze Rod | Ghast Tear
    In League of Legends, which dragon spawns after the elemental dragons once a team has a soul? | Elder Dragon | Baron Nashor | Rift Herald | Void Grub
    Which League of Legends champion is known as the Swift Scout? | Teemo | Kled | Rumble | Tristana
    In VALORANT, what is the bomb called? | The Spike | The Charge | The Core | The Device
    Which VALORANT agent can revive a fallen teammate? | Sage | Skye | Killjoy | Viper
    What is the name of the hero in The Legend of Zelda games? | Link | Zelda | Ganon | Epona
    Which company makes the PlayStation? | Sony | Microsoft | Nintendo | Sega
    Which game made Fortnite's battle royale mode famous in 2017? | Fortnite | Apex Legends | PUBG | Warzone
    What colour is Sonic the Hedgehog? | Blue | Red | Green | Yellow
    In Pac-Man, what are the four ghosts trying to do? | Catch Pac-Man | Eat the dots | Guard the fruit | Open the gate
    Which game has players hiding a traitor among a spaceship crew? | Among Us | Fall Guys | Phasmophobia | Lethal Company
    In Tetris, what do you clear by filling a whole row? | A line | A block | A tower | A stage
    Which company made Overwatch? | Blizzard | Riot Games | Valve | Bungie
    What is the name of the plumber's dinosaur-riding island in Super Mario World? | Dinosaur Land | Yoshi's Island | Isle Delfino | Mushroom Kingdom
    In Pokémon, which type is strong against Water? | Grass | Fire | Rock | Ground
    Which studio makes The Witcher 3 and Cyberpunk 2077? | CD Projekt Red | Bethesda | BioWare | Ubisoft
    In The Sims, what colour is the diamond above a Sim's head? | Green | Blue | Red | Gold
    What is the name of the company behind League of Legends? | Riot Games | Blizzard | Valve | Tencent Games
  ` },
  history: { name: "History", questions: `
    Who was the first emperor of Rome? | Augustus | Julius Caesar | Nero | Caligula
    In which year did Christopher Columbus first reach the Americas? | 1492 | 1488 | 1501 | 1520
    In which year was the Battle of Hastings? | 1066 | 1086 | 1016 | 1166
    Who won the Battle of Hastings? | William the Conqueror | Harold Godwinson | Edward the Confessor | Alfred the Great
    Which king of England had six wives? | Henry VIII | Henry VII | Edward VI | Richard III
    Which charter, sealed by King John in 1215, limited the king's power? | Magna Carta | Domesday Book | Bill of Rights | Act of Union
    In which year did the French Revolution begin? | 1789 | 1776 | 1799 | 1815
    Which French queen was executed during the French Revolution? | Marie Antoinette | Joséphine | Catherine de' Medici | Eleanor of Aquitaine
    Who was defeated at the Battle of Waterloo in 1815? | Napoleon Bonaparte | The Duke of Wellington | Louis XVI | Horatio Nelson
    In which year was the American Declaration of Independence adopted? | 1776 | 1789 | 1765 | 1812
    Who was the US president during the American Civil War? | Abraham Lincoln | Ulysses S. Grant | Andrew Johnson | James Buchanan
    Which plague killed around a third of Europe's people in the 1300s? | The Black Death | Smallpox | Cholera | Spanish flu
    Who led the Soviet Union during World War II? | Joseph Stalin | Vladimir Lenin | Nikita Khrushchev | Leon Trotsky
    Which Anglo-Saxon king of Wessex fought off the Vikings and is called the Great? | Alfred | Æthelred | Edward | Cnut
    Which ancient wonder was a giant statue at the harbour of Rhodes? | The Colossus | The Lighthouse | The Hanging Gardens | The Mausoleum
    Whose tomb did Howard Carter find in Egypt's Valley of the Kings in 1922? | Tutankhamun | Ramesses II | Khufu | Akhenaten
    Which queen of Egypt was allied with Julius Caesar and Mark Antony? | Cleopatra | Nefertiti | Hatshepsut | Nefertari
    Which Roman town was buried by the eruption of Mount Vesuvius in AD 79? | Pompeii | Ostia | Ravenna | Carthage
    Which Carthaginian general crossed the Alps with war elephants? | Hannibal | Hamilcar | Scipio | Spartacus
    Who founded the Mongol Empire? | Genghis Khan | Kublai Khan | Attila the Hun | Tamerlane
    Which Norse explorer is thought to have reached North America around the year 1000? | Leif Erikson | Erik the Red | Ragnar Lothbrok | Harald Hardrada
    In which year did the Great Fire of London happen? | 1666 | 1605 | 1688 | 1702
    What did Guy Fawkes and his plotters try to blow up in 1605? | The Houses of Parliament | The Tower of London | St Paul's Cathedral | Buckingham Palace
    Who was queen of England when the Spanish Armada was defeated in 1588? | Elizabeth I | Mary I | Victoria | Anne
    Which explorer led the first expedition to sail around the world, though he died on the way? | Ferdinand Magellan | Francis Drake | Vasco da Gama | James Cook
    Who was the first European to sail to India around the south of Africa? | Vasco da Gama | Christopher Columbus | Ferdinand Magellan | John Cabot
    Who brought printing with movable type to Europe around 1450? | Johannes Gutenberg | William Caxton | Martin Luther | Leonardo da Vinci
    Who started the Protestant Reformation in 1517? | Martin Luther | John Calvin | Henry VIII | Thomas Cranmer
    Whose assassination in 1914 sparked World War I? | Archduke Franz Ferdinand | Tsar Nicholas II | Kaiser Wilhelm II | King Edward VII
    Which country did Germany invade on 1 September 1939, starting World War II in Europe? | Poland | France | Belgium | Norway
    Which US naval base did Japan attack in December 1941? | Pearl Harbor | San Diego | Midway | Norfolk
    What was the code name for the Allied invasion of Normandy in 1944? | Operation Overlord | Operation Barbarossa | Operation Market Garden | Operation Sea Lion
    Who was the first woman to be UK prime minister? | Margaret Thatcher | Theresa May | Barbara Castle | Indira Gandhi
    Who led India's non-violent campaign for independence from Britain? | Mahatma Gandhi | Jawaharlal Nehru | Muhammad Ali Jinnah | Subhas Chandra Bose
    In which year did India gain independence? | 1947 | 1950 | 1939 | 1962
    Who was freed from prison in 1990 and became South Africa's president in 1994? | Nelson Mandela | Desmond Tutu | F. W. de Klerk | Thabo Mbeki
    Who gave the I Have a Dream speech in Washington in 1963? | Martin Luther King Jr. | Malcolm X | John F. Kennedy | Frederick Douglass
    Which people built the city of Tenochtitlan, where Mexico City is today? | Aztecs | Maya | Inca | Olmecs
    Which Spanish conquistador brought down the Aztec Empire? | Hernán Cortés | Francisco Pizarro | Juan Ponce de León | Hernando de Soto
    Under which Chinese dynasty was most of today's Great Wall built? | Ming | Qin | Han | Tang
    Which Chinese emperor was buried with the Terracotta Army? | Qin Shi Huang | Kublai Khan | Puyi | Wu of Han
    Which Macedonian king conquered the Persian Empire? | Alexander the Great | Philip II | Darius III | Leonidas
    Which Spartan king led the stand at Thermopylae in 480 BC? | Leonidas | Xerxes | Pericles | Themistocles
    Who was assassinated on the Ides of March in 44 BC? | Julius Caesar | Augustus | Mark Antony | Pompey
    What was the network of trade routes linking China with the Mediterranean called? | The Silk Road | The Amber Road | The Royal Road | The Salt Road
    In which country did the Industrial Revolution begin? | Great Britain | France | Germany | United States
    Which nurse was called the Lady with the Lamp in the Crimean War? | Florence Nightingale | Mary Seacole | Edith Cavell | Clara Barton
    What was the name of the first artificial satellite, launched in 1957? | Sputnik 1 | Vostok 1 | Explorer 1 | Luna 1
    In which year did the Soviet Union break up? | 1991 | 1989 | 1985 | 1995
    Which US president resigned after the Watergate scandal? | Richard Nixon | Gerald Ford | Lyndon B. Johnson | Jimmy Carter
    Who was the first woman to fly solo across the Atlantic Ocean? | Amelia Earhart | Amy Johnson | Bessie Coleman | Jean Batten
    Which explorer's ship Endeavour mapped the east coast of Australia in 1770? | James Cook | Abel Tasman | Matthew Flinders | William Dampier
    Who was the first Prime Minister of Australia? | Edmund Barton | Robert Menzies | Alfred Deakin | John Curtin
    Who wrote the Communist Manifesto with Friedrich Engels? | Karl Marx | Vladimir Lenin | Leon Trotsky | Joseph Stalin
    Which French queen is famously (and probably wrongly) quoted saying "Let them eat cake"? | Marie Antoinette | Catherine de' Medici | Joséphine | Eleanor of Aquitaine
    Which war was fought between the North and South of the United States from 1861 to 1865? | The American Civil War | The War of 1812 | The Revolutionary War | The Mexican War
    What was the name of the plane that dropped the atomic bomb on Hiroshima? | Enola Gay | Bockscar | Memphis Belle | Spirit of St. Louis
    Who was the first person to reach the South Pole? | Roald Amundsen | Robert Falcon Scott | Ernest Shackleton | Douglas Mawson
    Who was the first person in space? | Yuri Gagarin | Neil Armstrong | Alan Shepard | John Glenn
  ` },
  league: { name: "League & VALORANT", questions: `
    In League of Legends, what is announced when the whole enemy team is dead at once? | Ace | Pentakill | Rampage | Legendary
    What is it called when one player kills all five enemies in quick succession? | Pentakill | Ace | Quadra kill | Wipe
    What is the big structure each team must destroy to win a game of League? | Nexus | Inhibitor | Core | Ancient
    On which map is ARAM played? | Howling Abyss | Twisted Treeline | Crystal Scar | Summoner's Rift
    Which summoner spell blinks you a short distance? | Flash | Ghost | Teleport | Cleanse
    Which summoner spell does a jungler almost always take? | Smite | Ignite | Exhaust | Barrier
    Which item brings you back to life after you die? | Guardian Angel | Zhonya's Hourglass | Spirit Visage | Warmog's Armor
    Which item puts you in golden stasis, untargetable for a moment? | Zhonya's Hourglass | Guardian Angel | Banshee's Veil | Quicksilver Sash
    Which champion is known as the Nine-Tailed Fox? | Ahri | Kitsune | Kindred | Neeko
    Which champion is known as the Unforgiven? | Yasuo | Yone | Riven | Irelia
    Which champion is known as the Darkin Blade? | Aatrox | Kayn | Varus | Naafiri
    Which champion is known as the Might of Demacia? | Garen | Jarvan IV | Galio | Lucian
    Which champion is Lux's older brother? | Garen | Jarvan IV | Xin Zhao | Lucian
    Which champion is known as the Lady of Clockwork? | Orianna | Camille | Zeri | Seraphine
    Which champion is known as the Chronokeeper? | Zilean | Ekko | Bard | Ryze
    Which champion is known as the Fire below the Mountain? | Ornn | Volibear | Braum | Sion
    Which champion is known as the Chain Warden? | Thresh | Mordekaiser | Hecarim | Yorick
    Which champion is known as the Great Steam Golem? | Blitzcrank | Rumble | Galio | Urgot
    What is the name of Annie's teddy bear? | Tibbers | Willump | Bear | Snuggles
    What is the name of Nunu's yeti friend? | Willump | Tibbers | Braum | Poro
    Which champion is Draven's brother? | Darius | Swain | Talon | Sion
    Which champion is Xayah's partner? | Rakan | Kayn | Ezreal | Sett
    Which champion is really two spirits, Lamb and Wolf? | Kindred | Nidalee | Warwick | Rengar
    Which champion is known as the River King? | Tahm Kench | Fizz | Nautilus | Ivern
    Which champion is known as the Mad Chemist? | Singed | Viktor | Twitch | Heimerdinger
    Which champion is known as the Prodigal Explorer? | Ezreal | Taliyah | Sivir | Lucian
    Which champion is known as the Boy Who Shattered Time? | Ekko | Zilean | Kled | Zeri
    Which champion is known as the Ruined King? | Viego | Mordekaiser | Kalista | Hecarim
    Which champion is obsessed with the number four? | Jhin | Jinx | Twisted Fate | Caitlyn
    Which champion is known as the Saltwater Scourge? | Gangplank | Miss Fortune | Graves | Pyke
    Gangplank and Miss Fortune come from which port city? | Bilgewater | Piltover | Zaun | Ionia
    Which League region bans magic and hunts mages? | Demacia | Noxus | Ionia | Freljord
    Kai'Sa is known as the Daughter of what? | The Void | The Stars | The Sun | The Shadow Isles
    Which four champions make up the pop group K/DA? | Ahri, Akali, Evelynn, Kai'Sa | Ahri, Lux, Jinx, Seraphine | Akali, Qiyana, Sona, Kai'Sa | Evelynn, Miss Fortune, Ahri, Sona
    In Arcane, which champion is Jinx's older sister? | Vi | Caitlyn | Sevika | Mel
    In Arcane, which city lies beneath Piltover? | Zaun | Noxus | Bilgewater | Ixtal
    On which streaming service is Arcane shown? | Netflix | Disney+ | Prime Video | Max
    Which team does the legendary mid laner Faker play for? | T1 | Gen.G | DRX | Hanwha Life Esports
    What does MSI stand for in League esports? | Mid-Season Invitational | Main Stage International | Masters Series Invitational | Mid-Split Invitational
    In VALORANT, which side plants the Spike? | Attackers | Defenders | Both | Neither
    Which VALORANT weapon is the big, expensive sniper rifle? | Operator | Marshal | Guardian | Sheriff
    Which VALORANT map has one-way teleporters? | Bind | Haven | Split | Ascent
    Which VALORANT map has three bomb sites? | Haven | Bind | Split | Icebox
    Which VALORANT agent dashes with the wind and is from South Korea? | Jett | Neon | Yoru | Raze
    Which German VALORANT agent builds turrets and gadgets? | Killjoy | Cypher | Deadlock | Chamber
    Which VALORANT agent heals or slips away by eating the souls of enemies she kills? | Reyna | Fade | Clove | Viper
    Which VALORANT agent spies with tripwires and a camera and comes from Morocco? | Cypher | Chamber | Killjoy | Sova
    Which VALORANT agent scouts with a recon bolt from his bow? | Sova | Fade | Skye | Gekko
  ` },
  minecraft: { name: "Minecraft", questions: `
    Who first created Minecraft? | Markus "Notch" Persson | Jens Bergensten | Gabe Newell | Hideo Kojima
    Which company makes Minecraft? | Mojang | Valve | Epic Games | Ubisoft
    Which company bought Mojang in 2014? | Microsoft | Sony | Google | Amazon
    Which block do you need to build a Nether portal frame? | Obsidian | Netherrack | Crying obsidian | Blackstone
    What is the weakest pickaxe that can mine obsidian? | Diamond | Iron | Gold | Stone
    Netherite comes from which block found in the Nether? | Ancient Debris | Nether Quartz Ore | Magma Block | Gilded Blackstone
    Which mob picks up blocks and hates water? | Enderman | Creeper | Phantom | Ghast
    What do villagers use as money when trading? | Emeralds | Diamonds | Gold ingots | Iron ingots
    Which mob guards villages? | Iron Golem | Snow Golem | Vindicator | Allay
    Which floating Nether mob shoots fireballs and cries? | Ghast | Blaze | Wither | Phantom
    Which mob drops the rods you need for brewing stands? | Blaze | Ghast | Wither Skeleton | Magma Cube
    Where are blazes found? | Nether fortresses | Bastion remnants | Strongholds | End cities
    Which three skulls do you need to summon the Wither? | Wither skeleton skulls | Skeleton skulls | Creeper heads | Zombie heads
    Which blind mob in the Deep Dark tracks you by vibrations and sound? | The Warden | The Wither | The Evoker | The Ravager
    Where do you find Elytra? | End ships | Ancient cities | Ocean monuments | Woodland mansions
    Which mob drops the Totem of Undying? | Evoker | Vindicator | Witch | Pillager
    In which cave biome do axolotls spawn? | Lush caves | Dripstone caves | Deep Dark | Mushroom fields
    What red dust is used to make Minecraft circuits? | Redstone | Glowstone | Gunpowder | Blaze powder
    What are the names of Minecraft's two default player skins? | Steve and Alex | Steve and Ann | Alex and Herobrine | Notch and Jeb
    Which dimension is the Ender Dragon's home? | The End | The Nether | The Overworld | The Deep Dark
    How do you find a stronghold? | Throw Eyes of Ender | Follow a compass | Dig straight down | Ask a cartographer
    Which mob came from a mistake while making the pig's model? | Creeper | Slime | Zombie Pigman | Silverfish
    What do you need to make a cake? | Milk, sugar, egg and wheat | Milk, cocoa and wheat | Sugar, egg and apples | Wheat, honey and milk
    Which tool do you use to collect wool without killing a sheep? | Shears | Axe | Hoe | Bucket
    Which Minecraft server is home to SkyBlock and Bed Wars? | Hypixel | Mineplex | 2b2t | Cubecraft
    In Bed Wars, what happens when your bed is broken? | You can't respawn | You lose your items | Your team loses at once | Your island falls
    What heals the Ender Dragon during the fight? | End Crystals | Obsidian pillars | Chorus fruit | Endermen
    In Hypixel SkyBlock, where does every player start? | Their private island | The Hub | The Barn | The Park
    In Hypixel SkyBlock, which winter island hosts the Season of Jerry? | Jerry's Workshop | Glacite Tunnels | Frosty Peaks | The Winter Hub
  ` },
  oz: { name: "Australia", questions: `
    Adelaide is the capital of which state? | South Australia | Victoria | Western Australia | Tasmania
    Hobart is the capital of which state? | Tasmania | Victoria | Queensland | South Australia
    Darwin is the capital of which territory? | Northern Territory | Australian Capital Territory | Western Australia | Queensland
    Which is Australia's largest state by area? | Western Australia | Queensland | New South Wales | South Australia
    Which is Australia's smallest state? | Tasmania | Victoria | South Australia | New South Wales
    Which is Australia's longest river? | Murray River | Darling River | Murrumbidgee River | Lachlan River
    In which state does the Murray River reach the sea? | South Australia | Victoria | New South Wales | Queensland
    Uluru is in which state or territory? | Northern Territory | South Australia | Western Australia | Queensland
    What is Australia's national flower? | Golden wattle | Waratah | Kangaroo paw | Sturt's desert pea
    Which two animals hold up Australia's coat of arms? | Kangaroo and emu | Koala and kangaroo | Emu and kookaburra | Platypus and wombat
    Which Australian bird is famous for its laughing call? | Kookaburra | Galah | Magpie | Lyrebird
    Which egg-laying mammal has a duck-like bill? | Platypus | Echidna | Wombat | Numbat
    What do koalas eat? | Eucalyptus leaves | Bamboo | Wattle seeds | Grass
    Which animals are on the Australian one dollar coin? | Kangaroos | Emus | Platypuses | Koalas
    On what date is Australia Day? | 26 January | 25 April | 1 January | 26 December
    On what date is Anzac Day? | 25 April | 11 November | 26 January | 1 July
    The Melbourne Cup is run on which day? | The first Tuesday in November | The last Saturday in September | Boxing Day | The first Monday in March
    Which hardware store is famous for its weekend sausage sizzles? | Bunnings | Mitre 10 | Kmart | Harvey Norman
    Vegemite is made mostly from what? | Brewer's yeast extract | Malt and molasses | Beef stock | Soy sauce
    What are the sprinkles on fairy bread called? | Hundreds and thousands | Freckles | Sprinkles | Jimmies
    Which company makes Tim Tams? | Arnott's | Cadbury | Haigh's | Darrell Lea
    Which chocolate maker started in Adelaide in 1915? | Haigh's | Cadbury | Darrell Lea | Arnott's
    Farmers Union Iced Coffee is a cult favourite in which state? | South Australia | Queensland | Victoria | Tasmania
    Which stadium hosts the AFL Grand Final? | The MCG | Adelaide Oval | The Gabba | Optus Stadium
    Besides the Crows, which AFL club is from Adelaide? | Port Adelaide | Fremantle | Geelong | West Coast
    Which country does Australia play for the Ashes? | England | New Zealand | India | South Africa
    Who designed the Sydney Opera House? | Jørn Utzon | Frank Gehry | Walter Burley Griffin | Harry Seidler
    Who was known as the Crocodile Hunter? | Steve Irwin | Paul Hogan | Bindi Irwin | Malcolm Douglas
    Which Australian band sang Highway to Hell? | AC/DC | INXS | Midnight Oil | Cold Chisel
    Which Australian TV show stars a family of Blue Heeler dogs? | Bluey | Hi-5 | The Wiggles | Play School
    In which city is Bluey's family home? | Brisbane | Sydney | Adelaide | Melbourne
    What is the Australian slang word for flip-flops? | Thongs | Jandals | Slippers | Pluggers
    What is a "servo"? | A petrol station | A waiter | A bottle shop | A barbecue
    What is a "bottle-o"? | A bottle shop | A recycling depot | A milk bar | A pub
    In Aussie slang, what is "arvo"? | The afternoon | A barbecue | A friend | A holiday
    Which city hosted the 2000 Summer Olympics? | Sydney | Melbourne | Brisbane | Perth
    Which Australian city will host the 2032 Summer Olympics? | Brisbane | Sydney | Melbourne | Adelaide
  ` },
  science: { name: "Science & nature", questions: `
    Which star is closest to Earth? | The Sun | Proxima Centauri | Sirius | Polaris
    Which is the largest desert on Earth? | Antarctica | Sahara | Gobi | Arabian
    Which part of a cell is called its powerhouse? | Mitochondria | Nucleus | Ribosome | Cell wall
    What does DNA stand for? | Deoxyribonucleic acid | Dinitrogen acid | Dual nucleic atom | Deoxyribose nitrate acid
    Which is the only mammal that can truly fly? | Bat | Flying squirrel | Sugar glider | Flying fish
    Which gas makes up most of the air we breathe? | Nitrogen | Oxygen | Carbon dioxide | Argon
    What is the pH of pure water? | 7 | 0 | 5 | 10
    Who worked out the laws of motion and gravity in the 1680s? | Isaac Newton | Galileo Galilei | Albert Einstein | Johannes Kepler
    Who came up with the theory of evolution by natural selection? | Charles Darwin | Gregor Mendel | Louis Pasteur | Alfred Nobel
    Who was the first person to win two Nobel Prizes? | Marie Curie | Albert Einstein | Linus Pauling | Niels Bohr
    What is the chemical name for table salt? | Sodium chloride | Potassium chloride | Calcium carbonate | Sodium bicarbonate
    What is the chemical symbol for potassium? | K | P | Po | Pt
    What are diamonds made of? | Carbon | Silicon | Quartz | Calcium
    In 2006, Pluto was reclassified as what? | A dwarf planet | A comet | A moon | An asteroid
    What are the names of Mars's two moons? | Phobos and Deimos | Io and Europa | Titan and Rhea | Castor and Pollux
    Which planet has the Great Red Spot, a giant storm? | Jupiter | Saturn | Mars | Neptune
    Why can't sound travel through space? | There's no air to carry it | It's too cold | It's too dark | Gravity stops it
    What is a shark's skeleton made of? | Cartilage | Bone | Keratin | Chitin
    Which green pigment lets plants make food from sunlight? | Chlorophyll | Melanin | Carotene | Haemoglobin
    What do bees make honey from? | Nectar | Pollen | Sap | Water
    Botanically, which of these is a fruit? | Tomato | Carrot | Potato | Onion
    What is the hardest substance in the human body? | Tooth enamel | Bone | Fingernail | Skull
    What colour is an octopus's blood? | Blue | Red | Green | Clear
    What is the closest planet to Earth on average? | Mercury | Venus | Mars | The Moon
    Which scale measures how hard minerals are? | Mohs scale | Richter scale | Kelvin scale | Beaufort scale
    What is the coldest possible temperature called? | Absolute zero | Freezing point | Dew point | Triple point
    Which organ makes insulin? | Pancreas | Liver | Kidney | Stomach
  ` },
  screen: { name: "Film, TV & music", questions: `
    Who directed Jaws and Jurassic Park? | Steven Spielberg | George Lucas | James Cameron | Ridley Scott
    Who directed Titanic and Avatar? | James Cameron | Steven Spielberg | Peter Jackson | Christopher Nolan
    Which studio made Toy Story, the first fully computer-animated feature film? | Pixar | DreamWorks | Disney Animation | Illumination
    In The Lion King, what is the name of Simba's father? | Mufasa | Scar | Rafiki | Zazu
    In Frozen, what is the name of the snowman? | Olaf | Sven | Kristoff | Hans
    In Star Wars, who is revealed to be Luke Skywalker's father? | Darth Vader | Obi-Wan Kenobi | Emperor Palpatine | Han Solo
    What is the name of Han Solo's Wookiee co-pilot? | Chewbacca | Yoda | Lando | Greedo
    In Harry Potter, which house is Harry sorted into? | Gryffindor | Slytherin | Ravenclaw | Hufflepuff
    In which country were The Lord of the Rings films shot? | New Zealand | Australia | Ireland | Canada
    In Breaking Bad, what subject did Walter White teach? | Chemistry | Physics | Biology | Maths
    In The Office (US), what does Dunder Mifflin sell? | Paper | Printers | Insurance | Office chairs
    In Stranger Things, what is the dark mirror world called? | The Upside Down | The Shadow Realm | The Other Side | The Void
    In which town is Stranger Things set? | Hawkins | Derry | Twin Peaks | Riverdale
    In Game of Thrones, what is the seat of the king made of swords called? | The Iron Throne | The Sword Chair | The Dragon Seat | The Steel Crown
    In which town do The Simpsons live? | Springfield | Shelbyville | Quahog | South Park
    Where does SpongeBob SquarePants live? | In a pineapple under the sea | In a rock | In a shell | In a tiki head
    What is Iron Man's real name? | Tony Stark | Bruce Wayne | Steve Rogers | Peter Parker
    What is the name of Thor's hammer? | Mjolnir | Stormbreaker | Gungnir | Excalibur
    Where does Shrek live? | A swamp | A castle | A cave | A forest hut
    Which city does Batman protect? | Gotham City | Metropolis | Star City | Central City
    In Despicable Me, who is the Minions' boss? | Gru | Vector | Dr. Nefario | El Macho
    In Finding Nemo, what kind of fish is Nemo? | Clownfish | Blue tang | Goldfish | Pufferfish
    Which city were The Beatles from? | Liverpool | London | Manchester | Birmingham
    Who was called the King of Pop? | Michael Jackson | Elvis Presley | Prince | Justin Timberlake
    Who was the lead singer of Queen? | Freddie Mercury | Mick Jagger | David Bowie | Brian May
    Which band released Bohemian Rhapsody? | Queen | The Beatles | Led Zeppelin | The Rolling Stones
    What are Taylor Swift's fans called? | Swifties | Beliebers | Directioners | Little Monsters
    Who sang Shape of You? | Ed Sheeran | Shawn Mendes | Harry Styles | Justin Bieber
    Which rapper's real name is Marshall Mathers? | Eminem | Drake | Snoop Dogg | 50 Cent
    In The Matrix, which pill does Neo take? | Red | Blue | Green | White
    What is the name of the wizarding school in Harry Potter? | Hogwarts | Durmstrang | Beauxbatons | Ilvermorny
    What type of animal is Scooby-Doo? | Great Dane | Labrador | Beagle | Bloodhound
  ` },
  clan: { name: "Family Friendly", questions: `
    # Add your own clan questions here, one per line. Right answer first.

    Where does Dante Live? | 30 Arcowie Road Dernancourt | 8 Pitana Ave Para Vista | 16 Billabong Rd Gilles Plains | 6 Gladys Cres Athelstone
    What did Clammy1101 say to Honorable? | NIGGER | Nothing | Hello | :O
    
  ` },
};
