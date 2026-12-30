import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { LessonView } from '../components/friends/LessonView';
import { lessonFinishAction } from '../lib/friendLeagues';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function LessonScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'Lesson'>) {
  const { lessonKey, code } = route.params;
  return (
    <LessonView
      key={lessonKey}
      lessonKey={lessonKey}
      onOpenLesson={(next) => navigation.replace('Lesson', { lessonKey: next, code })}
      onFinish={() => {
        if (!code) return navigation.goBack();
        // Back to the home that opened the lesson (it refreshes on return); only a lesson with no home under it replaces itself with one.
        if (lessonFinishAction(navigation.getState().routes, code) === 'back') navigation.goBack();
        else navigation.replace('FriendLeagueHome', { code });
      }}
    />
  );
}
