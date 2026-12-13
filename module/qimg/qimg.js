import path from 'path';
import fs from 'fs-extra';

const __dirname = path.resolve();
const mainJson = fs.readJsonSync(path.join(__dirname, 'files', 'quiz', 'main.json'));

export function getQuizCategories() {
    return mainJson.categories.map((c, index) => ({
        index,
        arabicName: c.arabicName,
        path: c.path,
    }));
}

export default async function qimg(categoryIndex = null) {
    try {
        const categories = mainJson.categories;
        const selectedCategory =
            categoryIndex !== null && categories[Number(categoryIndex)]
                ? categories[Number(categoryIndex)]
                : categories[Math.floor(Math.random() * categories.length)];

        const categoriesJson = fs.readJsonSync(path.join(__dirname, `${selectedCategory.path}`));
        const randomTopic = categoriesJson.DataArray[Math.floor(Math.random() * categoriesJson.DataArray.length)];
        const randomlevel = randomTopic.files[Math.floor(Math.random() * randomTopic.files.length)];
        const qJson = fs.readJsonSync(path.join(__dirname, `${randomlevel.path}`));
        const randomQ = qJson[Math.floor(Math.random() * qJson.length)];
        const shuffledAnswers = shuffleArray([...randomQ.answers]);
        const correctAnswer = shuffledAnswers.find((answer) => answer.t === 1);

        return {
            category: selectedCategory.arabicName,
            divID: randomQ.id,
            topic: randomTopic.arabicName,
            question: randomQ.q.q,
            questionAudio: randomQ.q.audio,
            answers: shuffledAnswers,
            correctAnswer,
        };
    } catch (error) {
        console.error(error);
    }
}

function shuffleArray(array) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}
