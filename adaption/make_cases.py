"""The situations GhostWatch AI can show, each with a hand-written draft of what a field team should do.
Input for Adaption (Adaptive Data), which rewrites the drafts and translates them into Tamil. Written by hand:
contains no organisers' data and nothing about any user."""
import csv
from pathlib import Path

RULE = 'Never name a species the evidence does not support. Never say an animal is gone because it was not detected.'
CASES = [
    # id, what the site shows, draft advice
    ('known_both', 'A recording and a photo from the same site, close in time, both name the same species. The result is Known.', 'Accept the record after a quick look at the photo and the marked call. Two separate sources agree, so no extra visit is needed.'),
    ('known_sound', 'A recording names a species expected at this site with high confidence. There is no photo. The result is Known.', 'Listen to the marked call once. If it sounds right, keep the record. A photo is helpful but not required.'),
    ('known_photo', 'A photo names a species expected at this site with high confidence. There is no recording. The result is Known.', 'Check the box is on the animal. If it looks right, keep the record.'),
    ('ambiguous_sound', 'A recording is a possible match to a species, but the score is not high enough. The result is Ambiguous.', 'Do not record the species yet. Listen again and compare with a reference call. Record again at the same place and time of day.'),
    ('ambiguous_photo', 'A photo is a possible match to a species, but the score is not high enough. The result is Ambiguous.', 'Do not record the species yet. Look at other photos taken in the same minutes, and ask someone who knows the species.'),
    ('conflict_open', 'A recording and a photo from the same half hour name two different species, and neither is clearly stronger. No name is accepted.', 'Look at both files. There may be two animals: one calling and one in the photo. Record each only if its own evidence is clear.'),
    ('conflict_won', 'A recording and a photo from the same half hour name two different species. The stronger one was used, with lower confidence.', 'Check the weaker file too before accepting. It may show a second animal.'),
    ('not_expected', 'The result names a species that is not expected at this site.', 'Treat it as a likely mistake first. Keep the original file and the exact place and time. If it still looks right, ask an expert before reporting it.'),
    ('lookalike', 'A photo looks like a local species, but the model also sees a close relative from elsewhere, so it is not sure.', 'Compare the coat pattern, tail and size with close relatives that live here. Do not record the species until a person has confirmed it.'),
    ('unknown_sound', 'A clear call matches no species the model knows.', 'It may be a frog or insect, which the sound model covers poorly, or a new sound. Keep the file, note the habitat, and record again at the same hour.'),
    ('unknown_photo', 'An animal is visible in a photo but matches no species well enough.', 'Keep the photo. Note its size, colour and where it was. Ask a specialist for that kind of animal.'),
    ('cluster_sound', 'Several unknown recordings sound alike and form a group.', 'A repeated unknown call is worth a visit. Go at the time of day it was recorded, listen, and try to see the animal without disturbing it.'),
    ('cluster_photo', 'Several unknown photos look alike and form a group.', 'Review the group together. One clear photo may identify them all. Ask a specialist to name the group.'),
    ('overlap', 'Two or more species call at the same time in one recording.', 'Check each marked call separately. The weaker one needs its own confirmation.'),
    ('many_animals', 'More than one animal is visible in one photo.', 'Count the animals by eye and check whether they are all the same species. Do not add up counts from several photos: they may be the same animals.'),
    ('poor_photo', 'The photo is blurred, dark, or the animal is cut off by the edge.', 'Treat the name with care. Clean the lens and check the camera angle and height at the next visit.'),
    ('poor_sound', 'The recording is weak, noisy or distorted.', 'Treat the name with care. Check the microphone and move the recorder away from water, road or wind noise if possible.'),
    ('noise', 'The recording holds only background noise and no clear call.', 'Nothing to record. This does not mean no animals were there. If it happens often, check the recorder position.'),
    ('empty', 'The photo is empty: no animal was found.', 'Nothing to record. If many photos are empty, cut back grass or branches that move in front of the camera.'),
    ('person_vehicle', 'The photo shows a person or a vehicle.', 'Do not share the photo, to protect privacy. Handle it by your own office rules.'),
    ('ghost_loss', 'Detections of a species stopped at a site, but the analysis finds it is probably still there.', 'Do not report a loss. Check the equipment and survey again before deciding.'),
    ('genuine_loss', 'The analysis finds at least an 80% chance that a species has gone from a site.', 'Visit soon. Search with more than one method and at the right time of day. Note any change in canopy, water or disturbance.'),
    ('likely_loss', 'The analysis finds a 50 to 80% chance that a species has gone from a site.', 'Plan a visit to confirm before acting on it.'),
    ('false_start', 'A species was detected early on, but it was most likely a false alarm and never lived at the site.', 'Do not count this as a loss. No visit is needed only for this.'),
    ('phantom_gain', 'A species appears new at a site, but it is most likely a false alarm from newer firmware or poor conditions.', 'Do not report an arrival. Listen to or look at the original files first.'),
    ('genuine_gain', 'A species was most likely absent before and is present now.', 'Confirm with one clear recording or photo, then report the arrival.'),
    ('missed_before', 'A species looks new at a site, but was most likely there all along and missed.', 'Do not report an arrival. Earlier surveys probably missed it.'),
    ('unresolved', 'The data cannot say whether a species is still present at a site.', 'Do not guess. Put the site on the list for another survey with working equipment.'),
    ('silent_device', 'A recorder or camera recorded nothing during several surveys.', 'Check battery, memory card, settings and damage. Do not read the silence as missing animals.'),
    ('sensitive', 'The record is of a species whose location must be protected.', 'Do not share the exact place in messages, photos or social media. Remove location data before sharing a picture.'),
]


def main():
    out = Path(__file__).parent / 'field_guide_cases.csv'
    assert len({c[0] for c in CASES}) == len(CASES)
    with open(out, 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        w.writerow(['case_id', 'prompt', 'completion', 'rule'])
        for k, shown, draft in CASES:
            w.writerow([k, f'Situation shown by a wildlife monitoring system: {shown} What should a forest field worker in Tamil Nadu do next? Answer in two or three short, simple sentences.', draft, RULE])
    print(len(CASES), 'cases', out.stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
