#include <stdio.h>
#include <stdlib.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <fcntl.h>
#include <unistd.h>
/* evict|check files: share of pages in the file cache, after msync(MS_INVALIDATE) when argv[1] is "evict" */
int main(int c,char**v){for(int i=2;i<c;i++){int f=open(v[i],O_RDONLY);struct stat s;fstat(f,&s);void*m=mmap(0,s.st_size,PROT_READ,MAP_SHARED,f,0);
if(v[1][0]=='e')msync(m,s.st_size,MS_INVALIDATE);
if(v[1][0]=='w'){char*b=malloc(1<<20);while(read(f,b,1<<20)>0);free(b);}
size_t n=(s.st_size+getpagesize()-1)/getpagesize(),k=0;char*r=malloc(n);mincore(m,s.st_size,r);for(size_t j=0;j<n;j++)k+=r[j]&1;printf("%s %.4f\n",v[i],(double)k/n);}}
