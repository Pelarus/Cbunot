#include <stdio.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>

int main()
{
    /* 1. Matematik fonksiyonlari */
    printf("--- 1. Matematik fonksiyonlari ---\n");
    printf("2'nin 5. kuvveti (pow): %.2f\n", pow(2, 5));
    printf("e^1 degeri (exp): %.2f\n", exp(1));
    printf("-12.5'in mutlak degeri (fabs): %.2f\n", fabs(-12.5));
    printf("-18'in mutlak degeri (abs): %d\n", abs(-18));
    printf("81'in karekoku (sqrt): %.2f\n", sqrt(81));

    /* 2. Metin fonksiyonlari */
    char kelime1[] = "program";
    char kelime2[] = "program";
    char kelime3[] = "bilgisayar";
    char kelime4[] = "Merhaba";
    char kelime5[] = "DUNYA";
    char kelime6[] = "kalem";

    printf("\n--- 2. Metin fonksiyonlari ---\n");
    printf("kelime1 uzunlugu (strlen): %d\n", (int)strlen(kelime1));

    printf("kelime1 ve kelime2 karsilastirmasi (strcmp): ");
    if (strcmp(kelime1, kelime2) == 0)
        printf("Kelimeler ayni.\n");
    else
        printf("Kelimeler farkli.\n");

    printf("kelime1 ve kelime3 karsilastirmasi (strcmp): ");
    if (strcmp(kelime1, kelime3) != 0)
        printf("Kelimeler farkli.\n");
    else
        printf("Kelimeler ayni.\n");

    printf("kelime4 buyuk harfle (strupr): %s\n", strupr(kelime4));
    printf("kelime5 kucuk harfle (strlwr): %s\n", strlwr(kelime5));
    printf("kelime6 ters cevrilmis (strrev): %s\n", strrev(kelime6));

    /* 3. Rastgele sayi fonksiyonlari */
    printf("\n--- 3. Rastgele sayi fonksiyonlari ---\n");
    srand(10); /* Deneme icin srand(10) yerine srand(20) yazilabilir */
    printf("1. rastgele sayi (rand): %d\n", rand());
    printf("2. rastgele sayi (rand): %d\n", rand());
    printf("3. rastgele sayi (rand): %d\n", rand());

    return 0;
}
